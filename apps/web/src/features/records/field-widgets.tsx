import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  extractSelectOptions,
  type FieldType,
  type FilterNode,
} from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { ExternalLink, Mail, Phone, Plus, X } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { fetchRecordList, fetchRelationOptions } from "@/lib/api/data";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { localInputToUtcIso } from "./datetime";
import { getRecordDisplayLabel } from "./display-field";
import { getDynamicDomainFromField, getStaticDomainFromField } from "./dynamic-overrides";
import { getFieldStyleClasses, getFieldWidget } from "./form-layout-helpers";
import { shortenId } from "./format";
import { ManyToManyTagsWidget } from "./ManyToManyTagsWidget";
import { OneToManyTableWidget } from "./OneToManyTableWidget";
import { canQuickCreateTarget, RelationQuickCreateModal } from "./RelationQuickCreateModal";
import { RichTextEditorWidget } from "./RichTextEditorWidget";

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
  dynamicFilter?: FilterNode | null;
  parentApp?: string;
  parentModel?: string;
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
  dynamicFilter,
  parentApp,
  parentModel,
  t,
}: FieldWidgetProps): ReactElement {
  const relation = field.relation;
  const targetModel =
    relation && resolveTargetModel ? resolveTargetModel(relation.app, relation.model) : undefined;
  const staticDomain = getStaticDomainFromField(field);
  const dynamicDomain =
    getDynamicDomainFromField(field) ?? (dynamicFilter ? (dynamicFilter as FilterNode) : null);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [selectedLabelOverride, setSelectedLabelOverride] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const allowQuickCreate = canQuickCreateTarget(targetModel);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const trimmedSearch = debouncedSearch.trim();

  const useRelationEndpoint = Boolean(parentApp && parentModel);

  const pickerQuery = useQuery({
    queryKey: queryKeys.data.list(companyCode, relation?.app ?? "", relation?.model ?? "", {
      formPickerSearch: trimmedSearch,
      ...(staticDomain ? { staticDomain } : {}),
      ...(dynamicDomain ? { dynamicDomain } : {}),
      limit: 20,
    }),
    queryFn: async ({ signal }) => {
      if (useRelationEndpoint && parentApp && parentModel) {
        const res = await fetchRelationOptions(
          {
            companyId,
            app: parentApp,
            model: parentModel,
            fieldApiName: field.apiName,
            body: {
              ...(trimmedSearch.length > 0 ? { q: trimmedSearch } : {}),
              limit: 20,
              offset: 0,
              ...(dynamicDomain !== null ? { dynamicDomain } : {}),
            },
          },
          signal,
        );
        return { data: res.items.map((item) => item.record) };
      }
      return fetchRecordList(
        {
          companyId,
          app: relation?.app ?? "",
          model: relation?.model ?? "",
          ...(trimmedSearch.length > 0 ? { q: trimmedSearch } : {}),
          ...(dynamicDomain ? { filter: dynamicDomain } : {}),
          limit: 20,
          offset: 0,
          withTotal: false,
        },
        signal,
      );
    },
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
  } else if (selectedLabelOverride && selectedLabelOverride.id === value) {
    selectedLabel = selectedLabelOverride.label;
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
        {value && relation && relation.targetReadable && (
          <Link
            to={`/c/${companyCode}/apps/${relation.app}/${relation.model}/${value}`}
            aria-label={t("form.openLinkedRecord")}
            title={t("form.openLinkedRecord")}
            data-testid={`open-relation-${field.apiName}`}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <ExternalLink className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </Link>
        )}
        {value && !disabled && (
          <button
            type="button"
            aria-label={t("form.actions.clear")}
            data-testid={`clear-relation-${field.apiName}`}
            onClick={() => {
              onChange("");
              setSelectedLabelOverride(null);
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
          {pickerQuery.isLoading ? (
            <li
              data-testid={`relation-loading-${field.apiName}`}
              className="px-2 py-1.5 text-xs text-muted-foreground"
            >
              {t("common.loading")}
            </li>
          ) : pickerQuery.isError ? (
            <li
              role="alert"
              data-testid={`relation-error-${field.apiName}`}
              className="px-2 py-1.5 text-xs text-destructive"
            >
              {t("errors.UNKNOWN")}
            </li>
          ) : records.length === 0 ? (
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
                      setSelectedLabelOverride({ id: rec.id, label });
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
          {allowQuickCreate && targetModel && relation && (
            <li className="mt-1 border-t border-border pt-1">
              <button
                type="button"
                data-testid={`quick-create-btn-${field.apiName}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  setDropdownOpen(false);
                  setQuickCreateOpen(true);
                }}
                className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-start text-sm font-medium text-primary hover:bg-accent"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t("form.quickCreateOption", { model: targetModel.label })}</span>
              </button>
            </li>
          )}
        </ul>
      )}

      {allowQuickCreate && targetModel && relation && (
        <RelationQuickCreateModal
          open={quickCreateOpen}
          onOpenChange={setQuickCreateOpen}
          companyCode={companyCode}
          companyId={companyId}
          targetApp={relation.app}
          targetModel={targetModel}
          prefillText={searchInput}
          onCreated={(created) => {
            const label = getRecordDisplayLabel(created, targetModel);
            setSelectedLabelOverride({ id: created.id, label });
            onChange(created.id);
            setSearchInput("");
            onBlur();
          }}
        />
      )}
    </div>
  );
}

function isSafeExternalUrl(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  return trimmed.startsWith("https://") || trimmed.startsWith("http://");
}

function getTextareaHeightClass(height: "compact" | "normal" | "tall" | undefined): string {
  if (height === "compact") return "min-h-16";
  if (height === "tall") return "min-h-48";
  return "min-h-24";
}

function renderProgressBar(value: string): ReactElement {
  const num = Number.parseFloat(value);
  const pct = Number.isFinite(num) ? Math.min(100, Math.max(0, num)) : 0;
  return (
    <div
      className="h-2 w-full overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
    </div>
  );
}

export const FIELD_WIDGETS: Record<FieldType, FieldWidget> = {
  text: (props) => {
    const { id, field, value, onChange, onBlur, disabled, hasError, ariaDescribedBy, t } = props;
    const widget = getFieldWidget(field);
    const { displayStyle, fontSizeClass } = getFieldStyleClasses(field);

    if (widget === "richtext") {
      return <RichTextEditorWidget {...props} />;
    }

    if (widget === "textarea") {
      return (
        <textarea
          id={id}
          data-testid={`widget-${field.apiName}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          disabled={disabled}
          aria-invalid={hasError}
          aria-describedby={ariaDescribedBy}
          className={cn(
            "w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
            getTextareaHeightClass(displayStyle.height),
            fontSizeClass,
            hasError && "border-destructive",
          )}
        />
      );
    }

    if (widget === "email") {
      return (
        <div className="flex items-center gap-1.5">
          <Input
            id={id}
            type="email"
            data-testid={`widget-${field.apiName}`}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
            disabled={disabled}
            aria-invalid={hasError}
            aria-describedby={ariaDescribedBy}
            className={cn(fontSizeClass, hasError && "border-destructive")}
          />
          {value.includes("@") && (
            <a
              href={`mailto:${value}`}
              aria-label={t("widgets.email.sendLink")}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground hover:text-foreground"
            >
              <Mail className="h-4 w-4" aria-hidden="true" />
            </a>
          )}
        </div>
      );
    }

    if (widget === "url") {
      return (
        <div className="flex items-center gap-1.5">
          <Input
            id={id}
            type="url"
            data-testid={`widget-${field.apiName}`}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
            disabled={disabled}
            aria-invalid={hasError}
            aria-describedby={ariaDescribedBy}
            className={cn(fontSizeClass, hasError && "border-destructive")}
          />
          {isSafeExternalUrl(value) && (
            <a
              href={value}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("widgets.url.openLink")}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground hover:text-foreground"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          )}
        </div>
      );
    }

    if (widget === "phone") {
      return (
        <div className="flex items-center gap-1.5">
          <Input
            id={id}
            type="tel"
            data-testid={`widget-${field.apiName}`}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
            disabled={disabled}
            aria-invalid={hasError}
            aria-describedby={ariaDescribedBy}
            className={cn(fontSizeClass, hasError && "border-destructive")}
          />
          {value.trim().length > 0 && (
            <a
              href={`tel:${value.trim()}`}
              aria-label={t("widgets.phone.callLink")}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground hover:text-foreground"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
            </a>
          )}
        </div>
      );
    }

    if (widget === "color") {
      const swatchColor = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#3b82f6";
      return (
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={field.label}
            value={swatchColor}
            disabled={disabled}
            onChange={(e) => {
              onChange(e.target.value);
              onBlur();
            }}
            className="h-9 w-12 cursor-pointer rounded border border-input bg-background p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
          />
          <Input
            id={id}
            type="text"
            data-testid={`widget-${field.apiName}`}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
            disabled={disabled}
            aria-invalid={hasError}
            aria-describedby={ariaDescribedBy}
            className={cn("font-mono", fontSizeClass, hasError && "border-destructive")}
          />
        </div>
      );
    }

    return (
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
        className={cn(
          displayStyle.fontSize === "hero" && "h-12 text-2xl font-bold tracking-tight",
          displayStyle.fontSize === "large" && "h-10 text-lg font-semibold",
          hasError && "border-destructive",
        )}
      />
    );
  },

  number: ({ id, field, value, onChange, onBlur, disabled, hasError, ariaDescribedBy }) => {
    const widget = getFieldWidget(field);
    const { fontSizeClass } = getFieldStyleClasses(field);
    const inputEl = (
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
        className={cn("font-mono", fontSizeClass, hasError && "border-destructive")}
      />
    );
    if (widget === "progress") {
      return (
        <div className="space-y-1.5">
          {inputEl}
          {renderProgressBar(value)}
        </div>
      );
    }
    return inputEl;
  },

  decimal: ({ id, field, value, onChange, onBlur, disabled, hasError, ariaDescribedBy, t }) => {
    const widget = getFieldWidget(field);
    const { fontSizeClass } = getFieldStyleClasses(field);
    if (widget === "currency") {
      return (
        <div className="relative flex items-center">
          <span className="pointer-events-none absolute start-3 text-sm text-muted-foreground">
            {t("widgets.currency.symbol")}
          </span>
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
            className={cn("ps-7 font-mono", fontSizeClass, hasError && "border-destructive")}
          />
        </div>
      );
    }
    const inputEl = (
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
        className={cn("font-mono", fontSizeClass, hasError && "border-destructive")}
      />
    );
    if (widget === "progress") {
      return (
        <div className="space-y-1.5">
          {inputEl}
          {renderProgressBar(value)}
        </div>
      );
    }
    return inputEl;
  },

  boolean: ({ id, field, value, onChange, onBlur, disabled, hasError, ariaDescribedBy, t }) => {
    const widget = getFieldWidget(field);
    if (field.required || widget === "switch") {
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
              "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
              checked ? "bg-primary" : "bg-input",
            )}
          >
            <span
              className={cn(
                "pointer-events-none block h-5 w-5 rounded-full bg-background shadow-sm transition-transform",
                checked ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0",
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
    const widget = getFieldWidget(field);
    const options = extractSelectOptions(field.config);
    const storedVal =
      initialRecord && typeof initialRecord[field.apiName] === "string"
        ? (initialRecord[field.apiName] as string)
        : "";
    const hasStoredRemoved = storedVal.length > 0 && !options.some((o) => o.value === storedVal);

    if (widget === "radio") {
      return (
        <div
          id={id}
          role="radiogroup"
          aria-invalid={hasError}
          aria-describedby={ariaDescribedBy}
          data-testid={`widget-${field.apiName}`}
          className="flex flex-wrap gap-3 pt-1"
        >
          {options.map((opt) => (
            <label
              key={opt.value}
              className="flex cursor-pointer items-center gap-1.5 text-sm text-foreground"
            >
              <input
                type="radio"
                name={`radio-${field.apiName}`}
                value={opt.value}
                checked={value === opt.value}
                disabled={disabled}
                onChange={() => {
                  onChange(opt.value);
                  onBlur();
                }}
                className="h-4 w-4 accent-primary"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      );
    }

    if (widget === "pills") {
      return (
        <div
          id={id}
          role="radiogroup"
          aria-invalid={hasError}
          aria-describedby={ariaDescribedBy}
          data-testid={`widget-${field.apiName}`}
          className="flex flex-wrap gap-1.5"
        >
          {options.map((opt) => {
            const isSelected = value === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                data-testid={`pill-${field.apiName}-${opt.value}`}
                disabled={disabled}
                onClick={() => {
                  onChange(isSelected && !field.required ? "" : opt.value);
                  onBlur();
                }}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
                  isSelected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input bg-background text-foreground hover:bg-muted",
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      );
    }

    const selectEl = (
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

    if (widget === "badge") {
      const selectedOpt = options.find((o) => o.value === value);
      return (
        <div className="flex items-center gap-2">
          {selectEl}
          {selectedOpt && (
            <Badge variant="secondary" className="shrink-0">
              {selectedOpt.label}
            </Badge>
          )}
        </div>
      );
    }

    return selectEl;
  },

  many_to_one: (props) => <RelationFormPicker {...props} />,
  one_to_many: (props) => {
    const widget = getFieldWidget(props.field);
    return (
      <div data-widget-variant={widget}>
        <OneToManyTableWidget {...props} />
      </div>
    );
  },
  many_to_many: (props) => {
    const widget = getFieldWidget(props.field);
    return (
      <div data-widget-variant={widget}>
        <ManyToManyTagsWidget {...props} />
      </div>
    );
  },
};
