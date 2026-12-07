import type { CatalogField, CatalogModel, DataRecord, FieldType } from "@erp/shared";
import { Check, Minus } from "lucide-react";
import type { ReactElement } from "react";
import { Badge } from "@/components/ui/badge";
import { i18n } from "@/lib/i18n";
import { getRecordDisplayLabel } from "./display-field";
import {
  formatCalendarDate,
  formatDateTime,
  formatDecimalString,
  formatIntegerNumber,
  shortenId,
} from "./format";
import { formatManyToManyChips, formatOneToManyCount } from "./relations-helpers";

export interface CellRenderProps {
  value: unknown;
  field: CatalogField;
  record: DataRecord;
  resolveTargetModel?: (appApiName: string, modelApiName: string) => CatalogModel | undefined;
  t: (key: string) => string;
}

function tr(t: (key: string) => string, key: string, params?: Record<string, unknown>): string {
  return String((t as (k: string, p?: Record<string, unknown>) => unknown)(key, params));
}

export type CellRenderer = (props: CellRenderProps) => ReactElement;

interface SelectOptionItem {
  value: string;
  label: string;
}

function getSelectLabel(field: CatalogField, rawValue: string): string {
  const options = field.config.options;
  if (!Array.isArray(options)) {
    return rawValue;
  }
  for (const item of options) {
    if (
      typeof item === "object" &&
      item !== null &&
      "value" in item &&
      (item as SelectOptionItem).value === rawValue &&
      typeof (item as SelectOptionItem).label === "string"
    ) {
      return (item as SelectOptionItem).label;
    }
  }
  return rawValue;
}

function renderEmptyCell(t: (key: string) => string): ReactElement {
  return <span className="text-muted-foreground">{tr(t, "list.emptyCell")}</span>;
}

export const CELL_RENDERERS: Record<FieldType, CellRenderer> = {
  text: ({ value, t }) => {
    if (value === null || value === undefined || value === "") {
      return renderEmptyCell(t);
    }
    const text = String(value);
    return (
      <span className="block max-w-[260px] truncate" title={text}>
        {text}
      </span>
    );
  },

  number: ({ value, t }) => {
    if (value === null || value === undefined) {
      return <span className="block text-end text-muted-foreground">{t("list.emptyCell")}</span>;
    }
    const num = typeof value === "number" ? value : Number(value);
    return (
      <span className="block text-end font-mono text-sm tabular-nums">
        {formatIntegerNumber(num)}
      </span>
    );
  },

  decimal: ({ value, t }) => {
    if (value === null || value === undefined || value === "") {
      return <span className="block text-end text-muted-foreground">{t("list.emptyCell")}</span>;
    }
    const formatted = formatDecimalString(String(value));
    return (
      <span className="block text-end font-mono text-sm tabular-nums" title={formatted}>
        {formatted}
      </span>
    );
  },

  boolean: ({ value, t }) => {
    if (value === null || value === undefined) {
      return renderEmptyCell(t);
    }
    const boolVal = Boolean(value);
    return (
      <span className="inline-flex items-center gap-1.5 text-sm">
        {boolVal ? (
          <Check className="h-4 w-4 text-primary" aria-hidden="true" />
        ) : (
          <Minus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        )}
        <span>{boolVal ? t("list.booleanYes") : t("list.booleanNo")}</span>
      </span>
    );
  },

  date: ({ value, t }) => {
    if (value === null || value === undefined || value === "") {
      return renderEmptyCell(t);
    }
    const formatted = formatCalendarDate(String(value), i18n.language);
    return <span className="whitespace-nowrap text-sm">{formatted}</span>;
  },

  datetime: ({ value, t }) => {
    if (value === null || value === undefined || value === "") {
      return renderEmptyCell(t);
    }
    const { localText, utcTooltip } = formatDateTime(String(value), undefined, i18n.language);
    return (
      <span className="whitespace-nowrap text-sm" title={utcTooltip}>
        {localText}
      </span>
    );
  },

  select: ({ value, field, t }) => {
    if (value === null || value === undefined || value === "") {
      return renderEmptyCell(t);
    }
    const label = getSelectLabel(field, String(value));
    return <Badge variant="secondary">{label}</Badge>;
  },

  many_to_one: ({ value, field, record, resolveTargetModel, t }) => {
    if (value === null || value === undefined || value === "") {
      return renderEmptyCell(t);
    }

    const expandMap =
      typeof record._expand === "object" && record._expand !== null
        ? (record._expand as Record<string, unknown>)
        : undefined;
    const expandedObj =
      typeof value === "object" && value !== null
        ? (value as Record<string, unknown>)
        : typeof expandMap?.[field.apiName] === "object" && expandMap?.[field.apiName] !== null
          ? (expandMap[field.apiName] as Record<string, unknown>)
          : undefined;

    if (expandedObj) {
      const targetModel =
        field.relation && resolveTargetModel
          ? resolveTargetModel(field.relation.app, field.relation.model)
          : undefined;
      const label = getRecordDisplayLabel(expandedObj, targetModel);
      if (label) {
        return (
          <span className="block max-w-[220px] truncate font-medium" title={label}>
            {label}
          </span>
        );
      }
    }

    const rawId =
      typeof expandedObj?.id === "string" ? expandedObj.id : typeof value === "string" ? value : "";
    const short = shortenId(rawId);
    return (
      <span className="font-mono text-xs text-muted-foreground" title={rawId}>
        {short}
      </span>
    );
  },

  one_to_many: ({ value, t }) => {
    const count = formatOneToManyCount(value);
    return (
      <Badge variant="secondary" className="font-mono text-xs tabular-nums">
        {tr(t, "records.relations.listCount", { count })}
      </Badge>
    );
  },

  many_to_many: ({ value, t }) => {
    const { visible, overflow } = formatManyToManyChips(value, 3);
    if (visible.length === 0) {
      return renderEmptyCell(t);
    }
    return (
      <div className="flex flex-wrap items-center gap-1">
        {visible.map((item) => (
          <Badge key={item.id} variant="secondary" className="text-xs">
            {item.label}
          </Badge>
        ))}
        {overflow > 0 && (
          <Badge variant="outline" className="text-xs">
            {tr(t, "records.relations.moreChips", { count: overflow })}
          </Badge>
        )}
      </div>
    );
  },
};

export function isRightAlignedFieldType(type: FieldType): boolean {
  return type === "number" || type === "decimal";
}
