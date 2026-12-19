import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { fetchRecordList, fetchRelationOptions } from "@/lib/api/data";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { getRecordDisplayLabel } from "./display-field";
import { getDynamicDomainFromField, getStaticDomainFromField } from "./dynamic-overrides";
import type { FieldWidgetProps } from "./field-widgets";
import { shortenId } from "./format";
import type { ManyToManyChipItem } from "./relations-helpers";

function parseItemsFromValue(value: string): Array<ManyToManyChipItem & { unresolved?: boolean }> {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items: Array<ManyToManyChipItem & { unresolved?: boolean }> = [];
    for (const item of parsed) {
      if (typeof item === "string" && item.trim().length > 0) {
        items.push({
          id: item,
          label: shortenId(item),
          unresolved: true,
        });
      } else if (
        typeof item === "object" &&
        item !== null &&
        "id" in item &&
        "label" in item &&
        typeof (item as { id: unknown }).id === "string" &&
        typeof (item as { label: unknown }).label === "string"
      ) {
        items.push({
          id: (item as { id: string }).id,
          label: (item as { label: string }).label,
        });
      }
    }
    return items;
  } catch {
    return [];
  }
}

export function ManyToManyTagsWidget({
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
  parentApp,
  parentModel,
  t,
}: FieldWidgetProps): ReactElement {
  const relation = field.relation;
  const targetModel =
    relation && resolveTargetModel ? resolveTargetModel(relation.app, relation.model) : undefined;
  const canQuery = Boolean(relation && relation.targetReadable && !disabled);
  const staticDomain = getStaticDomainFromField(field);
  const dynamicDomain = getDynamicDomainFromField(field);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const rawSelectedItems = useMemo(() => parseItemsFromValue(value), [value]);
  const hasUnresolvedIds = useMemo(
    () => rawSelectedItems.some((item) => item.unresolved),
    [rawSelectedItems],
  );
  const selectedIds = useMemo(() => new Set(rawSelectedItems.map((i) => i.id)), [rawSelectedItems]);

  const listQuery = useQuery({
    queryKey: queryKeys.data.list(companyCode, relation?.app ?? "", relation?.model ?? "", {
      m2mPicker: field.apiName,
      q: debouncedSearch,
      ...(staticDomain ? { staticDomain } : {}),
      ...(dynamicDomain ? { dynamicDomain } : {}),
    }),
    queryFn: async ({ signal }) => {
      if (parentApp && parentModel) {
        const res = await fetchRelationOptions(
          {
            companyId,
            app: parentApp,
            model: parentModel,
            fieldApiName: field.apiName,
            body: {
              ...(debouncedSearch ? { q: debouncedSearch } : {}),
              limit: 50,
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
          limit: 50,
          offset: 0,
          ...(debouncedSearch ? { q: debouncedSearch } : {}),
        },
        signal,
      );
    },
    enabled: canQuery && (dropdownOpen || hasUnresolvedIds),
    staleTime: 15_000,
  });

  const resolvedLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const rec of listQuery.data?.data ?? []) {
      map.set(rec.id, getRecordDisplayLabel(rec, targetModel));
    }
    return map;
  }, [listQuery.data, targetModel]);

  const selectedItems = useMemo<ManyToManyChipItem[]>(
    () =>
      rawSelectedItems.map((item) => ({
        id: item.id,
        label: item.unresolved ? (resolvedLabelMap.get(item.id) ?? item.label) : item.label,
      })),
    [rawSelectedItems, resolvedLabelMap],
  );

  const availableOptions = useMemo(() => {
    const recs = listQuery.data?.data ?? [];
    return recs
      .map((rec) => ({
        id: rec.id,
        label: getRecordDisplayLabel(rec, targetModel),
      }))
      .filter((opt) => !selectedIds.has(opt.id));
  }, [listQuery.data, targetModel, selectedIds]);

  const emitItems = (nextItems: ManyToManyChipItem[]): void => {
    onChange(JSON.stringify(nextItems));
  };

  const handleAdd = (item: ManyToManyChipItem): void => {
    if (selectedIds.has(item.id)) return;
    emitItems([...selectedItems, item]);
    setSearchInput("");
    setDropdownOpen(false);
    onBlur();
  };

  const handleRemove = (targetId: string): void => {
    emitItems(selectedItems.filter((i) => i.id !== targetId));
    onBlur();
  };

  if (!relation || !relation.targetReadable) {
    return (
      <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
        {t("records.relations.targetUnavailable")}
      </div>
    );
  }

  return (
    <div className="relative space-y-2" data-testid={`widget-${field.apiName}`}>
      {selectedItems.length > 0 && (
        <div className="flex flex-wrap gap-1.5" data-testid={`m2m-chips-${field.apiName}`}>
          {selectedItems.map((item) => (
            <Badge key={item.id} variant="secondary" className="gap-1 pe-1.5">
              <span>{item.label}</span>
              {!disabled && (
                <button
                  type="button"
                  data-testid={`m2m-remove-${field.apiName}-${item.id}`}
                  aria-label={t("records.relations.removeTag", { label: item.label })}
                  onClick={() => handleRemove(item.id)}
                  className="rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </Badge>
          ))}
        </div>
      )}

      {!disabled && (
        <Input
          id={id}
          type="text"
          data-testid={`m2m-search-${field.apiName}`}
          value={searchInput}
          placeholder={t("records.relations.addTagsPlaceholder")}
          aria-invalid={hasError}
          aria-describedby={ariaDescribedBy}
          onFocus={() => setDropdownOpen(true)}
          onClick={() => setDropdownOpen(true)}
          onBlur={() => {
            window.setTimeout(() => setDropdownOpen(false), 150);
            onBlur();
          }}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setDropdownOpen(true);
          }}
          className={cn(hasError && "border-destructive")}
        />
      )}

      {dropdownOpen && !disabled && (
        <ul
          role="listbox"
          aria-label={field.label}
          className="absolute z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-md"
        >
          {listQuery.isLoading ? (
            <li className="px-2 py-2 text-xs text-muted-foreground">{t("common.loading")}</li>
          ) : availableOptions.length === 0 ? (
            <li className="px-2 py-2 text-xs text-muted-foreground">
              {t("records.relations.noTagsAvailable")}
            </li>
          ) : (
            availableOptions.map((opt) => (
              <li key={opt.id}>
                <button
                  type="button"
                  data-testid={`m2m-option-${field.apiName}-${opt.id}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleAdd(opt);
                  }}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-start text-sm hover:bg-accent"
                >
                  <span className="truncate">{opt.label}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
