import type { CatalogField, CatalogModel, FieldType } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { fetchRecordList } from "@/lib/api/data";
import { queryKeys } from "@/lib/query-keys";
import { getRecordDisplayLabel } from "./display-field";
import { shortenId } from "./format";

export interface FilterValueEditorProps {
  field?: CatalogField;
  value: unknown;
  onChange: (nextValue: unknown) => void;
  companyCode: string;
  companyId: string | null;
  resolveTargetModel?: (appApiName: string, modelApiName: string) => CatalogModel | undefined;
  onRelationLabelResolved?: (recordId: string, label: string) => void;
  ariaLabel: string;
}

export type FilterValueEditor = (props: FilterValueEditorProps) => ReactElement;

interface SelectOptionItem {
  value: string;
  label: string;
}

function getFieldSelectOptions(field: CatalogField | undefined): SelectOptionItem[] {
  const raw = field?.config.options;
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: SelectOptionItem[] = [];
  for (const item of raw) {
    if (
      typeof item === "object" &&
      item !== null &&
      "value" in item &&
      typeof (item as SelectOptionItem).value === "string"
    ) {
      const v = (item as SelectOptionItem).value;
      const l =
        typeof (item as SelectOptionItem).label === "string" ? (item as SelectOptionItem).label : v;
      result.push({ value: v, label: l });
    }
  }
  return result;
}

function isoToDatetimeLocalValue(isoVal: unknown): string {
  if (typeof isoVal !== "string" || !isoVal) {
    return "";
  }
  const d = new Date(isoVal);
  if (Number.isNaN(d.getTime())) {
    return "";
  }
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function RelationRecordPicker({
  field,
  value,
  onChange,
  companyCode,
  companyId,
  resolveTargetModel,
  onRelationLabelResolved,
  ariaLabel,
}: FilterValueEditorProps): ReactElement {
  const { t } = useTranslation();
  const [searchText, setSearchText] = useState("");
  const relation = field?.relation;
  const targetModel =
    relation && resolveTargetModel ? resolveTargetModel(relation.app, relation.model) : undefined;

  const trimmedSearch = searchText.trim();

  const pickerQuery = useQuery({
    queryKey: queryKeys.data.list(companyCode, relation?.app ?? "", relation?.model ?? "", {
      pickerSearch: trimmedSearch,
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
    enabled: Boolean(relation?.targetReadable),
  });

  if (!relation?.targetReadable) {
    return <span className="text-xs text-muted-foreground">{t("list.relationUnreadable")}</span>;
  }

  const records = pickerQuery.data?.data ?? [];
  const selectedId = typeof value === "string" ? value : "";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Input
        type="search"
        value={searchText}
        onChange={(e) => setSearchText(e.target.value)}
        placeholder={t("list.relationSearchPlaceholder")}
        aria-label={t("list.relationSearchPlaceholder")}
        data-testid="relation-picker-search"
        className="h-8 w-36 text-xs"
      />
      <select
        aria-label={ariaLabel}
        data-testid="filter-value-input"
        value={selectedId}
        onChange={(e) => {
          const nextId = e.target.value;
          onChange(nextId);
          const rec = records.find((r) => r.id === nextId);
          if (rec && onRelationLabelResolved) {
            onRelationLabelResolved(nextId, getRecordDisplayLabel(rec, targetModel));
          }
        }}
        className="h-8 min-w-[150px] rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <option value="">{t("list.filterValueLabel")}</option>
        {selectedId && !records.some((r) => r.id === selectedId) && (
          <option value={selectedId}>{shortenId(selectedId)}</option>
        )}
        {records.map((rec) => {
          const label = getRecordDisplayLabel(rec, targetModel);
          return (
            <option key={rec.id} value={rec.id}>
              {label}
            </option>
          );
        })}
      </select>
    </div>
  );
}

export const FILTER_VALUE_EDITORS: Record<FieldType, FilterValueEditor> = {
  text: ({ value, onChange, ariaLabel }) => (
    <Input
      type="text"
      aria-label={ariaLabel}
      data-testid="filter-value-input"
      value={typeof value === "string" ? value : ""}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 w-44 text-xs"
    />
  ),

  number: ({ value, onChange, ariaLabel }) => (
    <Input
      type="number"
      step="1"
      inputMode="numeric"
      aria-label={ariaLabel}
      data-testid="filter-value-input"
      value={typeof value === "number" ? String(value) : typeof value === "string" ? value : ""}
      onChange={(e) => {
        const raw = e.target.value.trim();
        if (raw === "") {
          onChange("");
          return;
        }
        const parsed = Number(raw);
        onChange(Number.isInteger(parsed) ? parsed : raw);
      }}
      className="h-8 w-36 text-xs"
    />
  ),

  decimal: ({ value, onChange, ariaLabel }) => (
    <Input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      data-testid="filter-value-input"
      value={typeof value === "string" ? value : ""}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 w-36 font-mono text-xs"
    />
  ),

  boolean: ({ value, onChange, ariaLabel }) => {
    const { t } = useTranslation();
    const strVal = value === false ? "false" : "true";
    return (
      <select
        aria-label={ariaLabel}
        data-testid="filter-value-input"
        value={strVal}
        onChange={(e) => onChange(e.target.value === "true")}
        className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <option value="true">{t("list.booleanTrue")}</option>
        <option value="false">{t("list.booleanFalse")}</option>
      </select>
    );
  },

  date: ({ value, onChange, ariaLabel }) => (
    <Input
      type="date"
      aria-label={ariaLabel}
      data-testid="filter-value-input"
      value={typeof value === "string" ? value : ""}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 w-40 text-xs"
    />
  ),

  datetime: ({ value, onChange, ariaLabel }) => (
    <Input
      type="datetime-local"
      aria-label={ariaLabel}
      data-testid="filter-value-input"
      value={isoToDatetimeLocalValue(value)}
      onChange={(e) => {
        const raw = e.target.value;
        if (!raw) {
          onChange("");
          return;
        }
        // If user passes a full ISO string with Z or offset (e.g. via programmatic fill) or local datetime-local
        const parsed = new Date(raw);
        if (!Number.isNaN(parsed.getTime())) {
          onChange(parsed.toISOString());
        }
      }}
      className="h-8 w-48 text-xs"
    />
  ),

  select: ({ field, value, onChange, ariaLabel }) => {
    const options = getFieldSelectOptions(field);
    const currentVal = typeof value === "string" ? value : (options[0]?.value ?? "");
    return (
      <select
        aria-label={ariaLabel}
        data-testid="filter-value-input"
        value={currentVal}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  },

  image: () => <span />,
  file: () => <span />,
  many_to_one: (props) => <RelationRecordPicker {...props} />,
  one_to_many: () => <span />,
  many_to_many: () => <span />,
};
