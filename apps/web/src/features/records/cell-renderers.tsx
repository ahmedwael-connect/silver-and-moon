import type {
  CatalogField,
  CatalogModel,
  DataRecord,
  FieldType,
  SelectOptionColor,
} from "@erp/shared";
import { Check, FileText, Minus, Star } from "lucide-react";
import type { ReactElement } from "react";
import { Badge } from "@/components/ui/badge";
import { getFieldFileUrl } from "@/lib/api/attachments";
import { i18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { getRecordDisplayLabel } from "./display-field";
import { getFieldWidget } from "./form-layout-helpers";
import {
  formatCalendarDate,
  formatDateTime,
  formatDecimalString,
  formatIntegerNumber,
  shortenId,
} from "./format";
import { formatManyToManyChips, formatOneToManyCount } from "./relations-helpers";
import { getCurrencySymbol, getSelectOptionColorClass } from "./select-colors";

export interface CellRenderProps {
  value: unknown;
  field: CatalogField;
  record: DataRecord;
  companyId?: string | null;
  appApiName?: string;
  modelApiName?: string;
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
  color?: SelectOptionColor;
}

function getSelectOptionMeta(
  field: CatalogField,
  rawValue: string,
): { label: string; color?: SelectOptionColor } {
  const options = field.config.options;
  if (!Array.isArray(options)) {
    return { label: rawValue };
  }
  for (const item of options) {
    if (
      typeof item === "object" &&
      item !== null &&
      "value" in item &&
      (item as SelectOptionItem).value === rawValue
    ) {
      const opt = item as SelectOptionItem;
      return {
        label: typeof opt.label === "string" ? opt.label : rawValue,
        ...(opt.color ? { color: opt.color } : {}),
      };
    }
  }
  return { label: rawValue };
}

function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  return trimmed.startsWith("https://") || trimmed.startsWith("http://");
}

function renderMiniProgress(num: number, showPercent: boolean): ReactElement {
  const pct = Number.isFinite(num) ? Math.min(100, Math.max(0, num)) : 0;
  return (
    <div className="flex min-w-[96px] items-center gap-2">
      <div
        className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <span className="font-mono text-xs tabular-nums text-foreground">
        {showPercent ? `${Math.round(pct)}%` : Math.round(pct)}
      </span>
    </div>
  );
}

function renderMiniRating(num: number): ReactElement {
  const stars = Number.isFinite(num) ? Math.min(5, Math.max(0, Math.round(num))) : 0;
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${stars}/5`}>
      {[1, 2, 3, 4, 5].map((idx) => (
        <Star
          key={idx}
          className={cn(
            "h-3.5 w-3.5",
            idx <= stars ? "fill-amber-400 text-amber-500" : "text-muted-foreground/30",
          )}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

function renderEmptyCell(t: (key: string) => string): ReactElement {
  return <span className="text-muted-foreground">{tr(t, "list.emptyCell")}</span>;
}

export const CELL_RENDERERS: Record<FieldType, CellRenderer> = {
  text: ({ value, field, t }) => {
    if (value === null || value === undefined || value === "") {
      return renderEmptyCell(t);
    }
    const text = String(value);
    const widget = getFieldWidget(field);
    if (widget === "color" && /^#[0-9a-fA-F]{6}$/.test(text.trim())) {
      const hex = text.trim();
      return (
        <span className="inline-flex items-center gap-1.5 font-mono text-xs">
          <span
            className="h-3.5 w-3.5 shrink-0 rounded-sm border border-border"
            style={{ backgroundColor: hex }}
            aria-hidden="true"
          />
          <span>{hex}</span>
        </span>
      );
    }
    if (widget === "email" && text.includes("@")) {
      return (
        <a
          href={`mailto:${text}`}
          onClick={(e) => e.stopPropagation()}
          className="block max-w-[240px] truncate text-primary underline-offset-2 hover:underline"
          title={text}
        >
          {text}
        </a>
      );
    }
    if (widget === "phone") {
      return (
        <a
          href={`tel:${text.trim()}`}
          onClick={(e) => e.stopPropagation()}
          className="whitespace-nowrap text-primary underline-offset-2 hover:underline"
          title={text}
        >
          {text}
        </a>
      );
    }
    if (widget === "url" && isSafeHttpUrl(text)) {
      return (
        <a
          href={text.trim()}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="block max-w-[240px] truncate text-primary underline-offset-2 hover:underline"
          title={text}
        >
          {text}
        </a>
      );
    }
    return (
      <span className="block max-w-[260px] truncate" title={text}>
        {text}
      </span>
    );
  },

  number: ({ value, field, t }) => {
    if (value === null || value === undefined) {
      return <span className="block text-end text-muted-foreground">{t("list.emptyCell")}</span>;
    }
    const num = typeof value === "number" ? value : Number(value);
    const widget = getFieldWidget(field);
    if (widget === "rating") {
      return renderMiniRating(num);
    }
    if (widget === "percentage") {
      return renderMiniProgress(num, true);
    }
    if (widget === "progress") {
      return renderMiniProgress(num, false);
    }
    return (
      <span className="block text-end font-mono text-sm tabular-nums">
        {formatIntegerNumber(num)}
      </span>
    );
  },

  decimal: ({ value, field, t }) => {
    if (value === null || value === undefined || value === "") {
      return <span className="block text-end text-muted-foreground">{t("list.emptyCell")}</span>;
    }
    const widget = getFieldWidget(field);
    const num = Number.parseFloat(String(value));
    if (widget === "rating") {
      return renderMiniRating(num);
    }
    if (widget === "percentage") {
      return renderMiniProgress(num, true);
    }
    if (widget === "progress") {
      return renderMiniProgress(num, false);
    }
    const formatted = formatDecimalString(String(value));
    if (widget === "currency") {
      const currencyCode =
        typeof field.config.currencyCode === "string" ? field.config.currencyCode : undefined;
      const symbol = getCurrencySymbol(currencyCode, tr(t, "widgets.currency.symbol"));
      const currencyDisplay = `${symbol} ${formatted}`;
      return (
        <span className="block text-end font-mono text-sm tabular-nums" title={formatted}>
          {currencyDisplay}
        </span>
      );
    }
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
    const { label, color } = getSelectOptionMeta(field, String(value));
    if (color) {
      return (
        <Badge
          variant="outline"
          className={cn("border", getSelectOptionColorClass(color, "badge"))}
        >
          {label}
        </Badge>
      );
    }
    return <Badge variant="secondary">{label}</Badge>;
  },

  image: ({ value, field, companyId, appApiName, modelApiName, t }) => {
    if (typeof value !== "string" || value.length === 0) {
      return renderEmptyCell(t);
    }
    const isCircle = field.config.shape === "circle";
    if (!appApiName || !modelApiName) {
      return (
        <span className="font-mono text-xs text-muted-foreground" title={value}>
          {shortenId(value)}
        </span>
      );
    }
    const src = getFieldFileUrl({
      companyId: companyId ?? null,
      app: appApiName,
      model: modelApiName,
      attachmentId: value,
      inline: true,
    });
    return (
      <img
        src={src}
        alt={field.label}
        className={cn(
          "h-8 w-8 border border-border object-cover",
          isCircle ? "rounded-full" : "rounded",
        )}
      />
    );
  },

  file: ({ value, companyId, appApiName, modelApiName, t }) => {
    if (typeof value !== "string" || value.length === 0) {
      return renderEmptyCell(t);
    }
    if (!appApiName || !modelApiName) {
      return (
        <span className="font-mono text-xs text-muted-foreground" title={value}>
          {shortenId(value)}
        </span>
      );
    }
    const href = getFieldFileUrl({
      companyId: companyId ?? null,
      app: appApiName,
      model: modelApiName,
      attachmentId: value,
    });
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium text-foreground hover:bg-accent"
      >
        <FileText className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
        <span>{tr(t, "widgets.media.downloadFile")}</span>
      </a>
    );
  },

  many_to_one: ({ value, field, record, resolveTargetModel, t }) => {
    if (value === null || value === undefined || value === "") {
      return renderEmptyCell(t);
    }

    const expandMap =
      typeof record._expand === "object" && record._expand !== null
        ? (record._expand as Record<string, unknown>)
        : typeof record._expanded === "object" && record._expanded !== null
          ? (record._expanded as Record<string, unknown>)
          : undefined;
    const expandedEntry = expandMap?.[field.apiName];
    if (typeof expandedEntry === "string" && expandedEntry.trim().length > 0) {
      return (
        <span className="block max-w-[220px] truncate font-medium" title={expandedEntry}>
          {expandedEntry}
        </span>
      );
    }
    const expandedObj =
      typeof value === "object" && value !== null
        ? (value as Record<string, unknown>)
        : typeof expandedEntry === "object" && expandedEntry !== null
          ? (expandedEntry as Record<string, unknown>)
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
