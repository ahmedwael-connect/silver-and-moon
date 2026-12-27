import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  evaluateModelFormulas,
  extractSelectOptions,
  isFormulaField,
  type RelationOptionItem,
} from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { ListPlus, Plus, Trash2, Unlink } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchRelationOptions } from "@/lib/api/data";
import { cn } from "@/lib/utils";
import { queryKeys } from "@/lib/query-keys";
import { localInputToUtcIso, utcIsoToLocalInput } from "./datetime";
import { getRecordDisplayLabel } from "./display-field";
import { getDynamicDomainFromField, getStaticDomainFromField } from "./dynamic-overrides";
import type { FieldWidgetProps } from "./field-widgets";
import { RelationPickerModal } from "./RelationPickerModal";
import {
  buildOneToManyDiff,
  computeOneToManyColumnSum,
  type OneToManyDiffPayload,
  type OneToManyRowState,
} from "./relations-helpers";

interface StoredOneToManyState {
  initialRows?: DataRecord[];
  rows?: OneToManyRowState[];
  diff?: OneToManyDiffPayload;
}

function parseRowsFromValue(
  value: string,
  editableFields: readonly CatalogField[],
): OneToManyRowState[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as StoredOneToManyState | DataRecord[];
    if (Array.isArray(parsed)) {
      return parsed.map((rec, idx) => toRowState(rec, idx, editableFields));
    }
    if (Array.isArray(parsed.rows)) {
      return parsed.rows;
    }
    if (Array.isArray(parsed.initialRows)) {
      return parsed.initialRows.map((rec, idx) => toRowState(rec, idx, editableFields));
    }
  } catch {
    return [];
  }
  return [];
}

function toRowState(
  rec: DataRecord,
  idx: number,
  editableFields: readonly CatalogField[],
): OneToManyRowState {
  const data: Record<string, unknown> = {};
  for (const f of editableFields) {
    const val = rec[f.apiName];
    data[f.apiName] = val === undefined || val === null ? "" : val;
  }
  const labels =
    typeof rec._labels === "object" && rec._labels !== null && !Array.isArray(rec._labels)
      ? (rec._labels as Record<string, string>)
      : undefined;
  return {
    localKey: rec.id || `row_${idx}`,
    id: rec.id,
    data,
    originalData: { ...data },
    ...(labels ? { labels } : {}),
  };
}

function InlineManyToOneSelect({
  col,
  childApp,
  childModel,
  value,
  initialLabel,
  disabled,
  companyCode,
  companyId,
  resolveTargetModel,
  onChange,
  testId,
  placeholder,
  loadingLabel,
  noResultsLabel,
  errorLabel,
}: {
  col: CatalogField;
  childApp: string;
  childModel: string;
  value: string;
  initialLabel?: string;
  disabled: boolean;
  companyCode: string;
  companyId: string | null;
  resolveTargetModel?: (appApiName: string, modelApiName: string) => CatalogModel | undefined;
  onChange: (nextVal: string) => void;
  testId: string;
  placeholder: string;
  loadingLabel: string;
  noResultsLabel: string;
  errorLabel: string;
}): ReactElement {
  const relation = col.relation;
  const targetModel =
    relation && resolveTargetModel ? resolveTargetModel(relation.app, relation.model) : undefined;
  const canQuery = Boolean(relation && relation.targetReadable) && !disabled;
  const staticDomain = getStaticDomainFromField(col);
  const dynamicDomain = getDynamicDomainFromField(col) ?? staticDomain;

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedLabelOverride, setSelectedLabelOverride] = useState<{
    id: string;
    label: string;
  } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const listQuery = useQuery({
    queryKey: queryKeys.data.list(companyCode, relation?.app ?? "", relation?.model ?? "", {
      o2mCellPicker: `${childApp}.${childModel}.${col.apiName}`,
      q: debouncedSearch,
      ...(staticDomain ? { staticDomain } : {}),
      ...(dynamicDomain ? { dynamicDomain } : {}),
    }),
    queryFn: async ({ signal }) => {
      const res = await fetchRelationOptions(
        {
          companyId,
          app: childApp,
          model: childModel,
          fieldApiName: col.apiName,
          body: {
            ...(debouncedSearch.length > 0 ? { q: debouncedSearch } : {}),
            limit: 50,
            offset: 0,
            ...(dynamicDomain !== null ? { dynamicDomain } : {}),
          },
        },
        signal,
      );
      return { data: res.items.map((item) => item.record) };
    },
    enabled: canQuery && dropdownOpen,
    staleTime: 30_000,
  });

  const options = useMemo(() => {
    const recs = listQuery.data?.data ?? [];
    return recs.map((r) => ({
      id: r.id,
      label: getRecordDisplayLabel(r, targetModel),
    }));
  }, [listQuery.data, targetModel]);

  const matchedOption = options.find((o) => o.id === value);
  const selectedLabel =
    matchedOption?.label ??
    (selectedLabelOverride && selectedLabelOverride.id === value
      ? selectedLabelOverride.label
      : initialLabel || value);

  return (
    <div className="relative min-w-32">
      <Input
        type="text"
        role="combobox"
        aria-expanded={dropdownOpen}
        aria-label={col.label}
        data-testid={testId}
        value={dropdownOpen ? searchInput : selectedLabel}
        placeholder={placeholder}
        disabled={disabled}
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
          window.setTimeout(() => setDropdownOpen(false), 150);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setDropdownOpen(false);
          }
        }}
        className="h-8 w-full min-w-32 text-sm"
      />
      {dropdownOpen && !disabled && (
        <ul
          role="listbox"
          aria-label={col.label}
          className="absolute z-30 mt-1 max-h-48 w-full min-w-44 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-md"
        >
          {listQuery.isLoading ? (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">{loadingLabel}</li>
          ) : listQuery.isError ? (
            <li role="alert" className="px-2 py-1.5 text-xs text-destructive">
              {errorLabel}
            </li>
          ) : options.length === 0 ? (
            <li className="px-2 py-1.5 text-xs text-muted-foreground">{noResultsLabel}</li>
          ) : (
            options.map((opt) => (
              <li key={opt.id} role="option" aria-selected={opt.id === value}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSelectedLabelOverride(opt);
                    onChange(opt.id);
                    setSearchInput("");
                    setDropdownOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-start text-xs hover:bg-accent"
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

export function OneToManyTableWidget({
  field,
  value,
  onChange,
  onBlur,
  disabled,
  companyCode,
  companyId,
  resolveTargetModel,
  initialRecord,
  parentApp,
  parentModel,
  t,
}: FieldWidgetProps): ReactElement {
  const relation = field.relation;
  const targetModel =
    relation && resolveTargetModel ? resolveTargetModel(relation.app, relation.model) : undefined;
  const keyCounterRef = useRef(0);
  const [pickerOpen, setPickerOpen] = useState(false);

  const allowLinkExisting = field.config.allowLinkExisting !== false;
  const allowCreateNew = field.config.allowCreateNew !== false;
  const dynamicDomain = getDynamicDomainFromField(field);
  const inverseField = targetModel?.fields.find((f) => f.apiName === relation?.inverseField);
  const inverseNullable = inverseField ? !inverseField.required : false;

  const editableFields = useMemo(() => {
    if (!targetModel) return [];
    const inverseApi = relation?.inverseField;
    const eligible = targetModel.fields.filter(
      (f) => f.apiName !== inverseApi && f.type !== "one_to_many" && f.type !== "many_to_many",
    );
    const configuredCols = relation?.columns;
    if (configuredCols && configuredCols.length > 0) {
      const byApi = new Map(eligible.map((f) => [f.apiName, f]));
      const ordered = configuredCols
        .map((c) => byApi.get(c))
        .filter((f): f is CatalogField => f !== undefined);
      if (ordered.length > 0) return ordered;
    }
    return eligible;
  }, [targetModel, relation]);

  const sumColumns = useMemo(() => new Set(relation?.sumColumns ?? []), [relation]);
  const workflowStateFields = useMemo(() => {
    const fields = new Set<string>();
    if (targetModel?.workflows) {
      for (const wf of targetModel.workflows) {
        if (wf.fieldApiName) {
          fields.add(wf.fieldApiName);
        }
      }
    }
    return fields;
  }, [targetModel]);
  const rows = useMemo(() => parseRowsFromValue(value, editableFields), [value, editableFields]);
  const activeRows = useMemo(() => rows.filter((r) => !r.deleted && !r.unlinked), [rows]);
  const alreadySelectedIds = useMemo(
    () => new Set(activeRows.map((r) => r.id).filter((id): id is string => Boolean(id))),
    [activeRows],
  );

  const emitChange = (nextRows: OneToManyRowState[]): void => {
    const diff = buildOneToManyDiff(nextRows, editableFields);
    onChange(JSON.stringify({ rows: nextRows, diff }));
  };

  const hasChildFormulas = useMemo(
    () => (targetModel ? targetModel.fields.some((f) => isFormulaField(f)) : false),
    [targetModel],
  );

  const applyChildFormulas = (data: Record<string, unknown>): Record<string, unknown> => {
    if (!targetModel || !hasChildFormulas) return data;
    const computed = evaluateModelFormulas(targetModel.fields, data);
    const next: Record<string, unknown> = { ...data };
    for (const f of targetModel.fields) {
      if (isFormulaField(f)) {
        const val = computed[f.apiName];
        next[f.apiName] = val === null || val === undefined ? "" : val;
      }
    }
    return next;
  };

  const handleAddRow = (): void => {
    keyCounterRef.current += 1;
    const initialData: Record<string, unknown> = {};
    for (const col of editableFields) {
      if (col.defaultValue !== undefined && col.defaultValue !== null) {
        initialData[col.apiName] = col.defaultValue;
      } else if (col.type === "boolean") {
        initialData[col.apiName] = false;
      } else {
        initialData[col.apiName] = "";
      }
    }
    const nextRows: OneToManyRowState[] = [
      ...rows,
      {
        localKey: `new_${Date.now()}_${keyCounterRef.current}`,
        data: applyChildFormulas(initialData),
      },
    ];
    emitChange(nextRows);
    onBlur();
  };

  const handleRemoveRow = (localKey: string): void => {
    const nextRows = rows
      .map((r) => {
        if (r.localKey !== localKey) return r;
        if (!r.id || r.linked) return null;
        return inverseNullable ? { ...r, unlinked: true } : { ...r, deleted: true };
      })
      .filter((r): r is OneToManyRowState => r !== null);
    emitChange(nextRows);
    onBlur();
  };

  const handleConfirmLinked = (selectedItems: RelationOptionItem[]): void => {
    if (selectedItems.length === 0) return;
    const selectedById = new Map(selectedItems.map((item) => [item.id, item]));
    const nextRows: OneToManyRowState[] = [];
    const seenIds = new Set<string>();

    for (const existing of rows) {
      if (existing.id && selectedById.has(existing.id)) {
        seenIds.add(existing.id);
        nextRows.push({
          ...existing,
          deleted: false,
          unlinked: false,
          linked: existing.linked ?? false,
        });
      } else {
        nextRows.push(existing);
      }
    }

    for (const item of selectedItems) {
      if (seenIds.has(item.id)) continue;
      const base = toRowState(item.record, nextRows.length, editableFields);
      nextRows.push({
        ...base,
        linked: true,
      });
    }

    emitChange(nextRows);
    onBlur();
  };

  const handleCellChange = (localKey: string, col: CatalogField, nextVal: unknown): void => {
    const nextRows = rows.map((r) => {
      if (r.localKey !== localKey) return r;
      return {
        ...r,
        data: applyChildFormulas({ ...r.data, [col.apiName]: nextVal }),
      };
    });
    emitChange(nextRows);
  };

  if (!relation || !relation.targetReadable || !targetModel) {
    return (
      <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
        {t("records.relations.targetUnavailable")}
      </div>
    );
  }

  return (
    <div className="space-y-2" data-testid={`widget-${field.apiName}`}>
      <div
        role="region"
        tabIndex={0}
        aria-label={t("records.relations.linesRegionLabel", { label: field.label })}
        className="overflow-x-auto rounded-md border border-border bg-background"
      >
        <table className="w-full border-collapse text-sm">
          <thead className="border-b border-border bg-muted/40">
            <tr>
              {editableFields.map((col) => (
                <th
                  key={col.apiName}
                  scope="col"
                  className="px-3 py-2 text-start text-xs font-medium text-muted-foreground"
                >
                  {col.label}
                </th>
              ))}
              {!disabled && (
                <th
                  scope="col"
                  className="w-12 px-2 py-2 text-end text-xs font-medium text-muted-foreground"
                >
                  <span className="sr-only">{t("records.relations.actionsColumn")}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {activeRows.length === 0 ? (
              <tr>
                <td
                  colSpan={editableFields.length + (disabled ? 0 : 1)}
                  className="px-3 py-4 text-center text-xs text-muted-foreground"
                >
                  {allowCreateNew && !disabled
                    ? t("records.relations.emptyLines")
                    : allowLinkExisting && !disabled
                      ? t("records.relations.emptyLinesSelectOnly")
                      : t("records.relations.emptyLinesReadOnly")}
                </td>
              </tr>
            ) : (
              activeRows.map((row, idx) => (
                <tr key={row.localKey} data-testid={`o2m-row-${field.apiName}-${idx}`}>
                  {editableFields.map((col) => {
                    const cellVal = row.data[col.apiName];
                    const strVal = cellVal === null || cellVal === undefined ? "" : String(cellVal);
                    const cellTestId = `o2m-cell-${field.apiName}-${idx}-${col.apiName}`;
                    const isReadonlySequence = Boolean(col.autoSequence && col.readonly);
                    const isWorkflowState = workflowStateFields.has(col.apiName);
                    const cellDisabled =
                      disabled || isFormulaField(col) || isReadonlySequence || isWorkflowState;

                    return (
                      <td key={col.apiName} className="px-2 py-1.5 align-middle">
                        {col.type === "boolean" ? (
                          <input
                            type="checkbox"
                            aria-label={col.label}
                            data-testid={cellTestId}
                            checked={Boolean(cellVal === true || cellVal === "true")}
                            disabled={cellDisabled}
                            onChange={(e) => handleCellChange(row.localKey, col, e.target.checked)}
                            onBlur={onBlur}
                            className="h-4 w-4 rounded border-input"
                          />
                        ) : col.type === "select" ? (
                          <select
                            aria-label={col.label}
                            data-testid={cellTestId}
                            value={strVal}
                            disabled={cellDisabled}
                            onChange={(e) => handleCellChange(row.localKey, col, e.target.value)}
                            onBlur={onBlur}
                            className="flex h-8 w-full min-w-28 rounded-md border border-input bg-background px-2 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <option value="">{t("form.selectPlaceholder")}</option>
                            {extractSelectOptions(col.config).map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : col.type === "many_to_one" ? (
                          <InlineManyToOneSelect
                            col={col}
                            childApp={relation.app}
                            childModel={relation.model}
                            value={strVal}
                            initialLabel={row.labels?.[col.apiName]}
                            disabled={cellDisabled}
                            companyCode={companyCode}
                            companyId={companyId}
                            resolveTargetModel={resolveTargetModel}
                            onChange={(next) => handleCellChange(row.localKey, col, next)}
                            testId={cellTestId}
                            placeholder={t("form.relationPlaceholder")}
                            loadingLabel={t("common.loading")}
                            noResultsLabel={t("list.relationNoResults")}
                            errorLabel={t("errors.UNKNOWN")}
                          />
                        ) : col.type === "datetime" ? (
                          <Input
                            type="datetime-local"
                            aria-label={col.label}
                            data-testid={cellTestId}
                            value={strVal ? utcIsoToLocalInput(strVal) : ""}
                            disabled={cellDisabled}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (!raw) {
                                handleCellChange(row.localKey, col, "");
                                return;
                              }
                              const converted = localInputToUtcIso(raw);
                              handleCellChange(
                                row.localKey,
                                col,
                                converted.ok ? converted.value : raw,
                              );
                            }}
                            onBlur={onBlur}
                            className="h-8 min-w-44 text-sm"
                          />
                        ) : (
                          <Input
                            type={col.type === "date" ? "date" : "text"}
                            inputMode={
                              col.type === "number"
                                ? "numeric"
                                : col.type === "decimal"
                                  ? "decimal"
                                  : undefined
                            }
                            aria-label={col.label}
                            data-testid={cellTestId}
                            value={strVal}
                            disabled={cellDisabled}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (col.type === "number") {
                                const trimmed = raw.trim();
                                const parsed = trimmed === "" ? "" : Number(trimmed);
                                handleCellChange(
                                  row.localKey,
                                  col,
                                  typeof parsed === "number" && Number.isSafeInteger(parsed)
                                    ? parsed
                                    : raw,
                                );
                              } else {
                                handleCellChange(row.localKey, col, raw);
                              }
                            }}
                            onBlur={onBlur}
                            className="h-8 min-w-24 text-sm"
                          />
                        )}
                      </td>
                    );
                  })}
                  {!disabled && (
                    <td className="px-2 py-1.5 text-end align-middle">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        data-testid={`o2m-remove-${field.apiName}-${idx}`}
                        aria-label={
                          row.id && !row.linked && inverseNullable
                            ? t("records.relations.unlinkLine", { index: idx + 1 })
                            : t("records.relations.removeLine", { index: idx + 1 })
                        }
                        title={
                          row.id && !row.linked && inverseNullable
                            ? t("records.relations.unlink")
                            : t("records.relations.delete")
                        }
                        onClick={() => handleRemoveRow(row.localKey)}
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      >
                        {row.id && !row.linked && inverseNullable ? (
                          <Unlink className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        )}
                      </Button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
          {sumColumns.size > 0 && (
            <tfoot className="border-t border-border bg-muted/30 font-medium">
              <tr>
                {editableFields.map((col, idx) => {
                  const isSummable = sumColumns.has(col.apiName);
                  const scale =
                    col.type === "decimal" && typeof col.config.scale === "number"
                      ? col.config.scale
                      : col.type === "number"
                        ? 0
                        : 2;
                  return (
                    <td
                      key={col.apiName}
                      data-testid={
                        isSummable ? `o2m-sum-${field.apiName}-${col.apiName}` : undefined
                      }
                      className={cn(
                        "px-3 py-2 text-xs text-foreground",
                        col.type === "number" || col.type === "decimal" || isSummable
                          ? "text-end font-mono tabular-nums"
                          : "text-start",
                      )}
                    >
                      {isSummable
                        ? computeOneToManyColumnSum(
                            activeRows.map((r) => r.data),
                            col.apiName,
                            scale,
                          )
                        : idx === 0
                          ? t("records.relations.total")
                          : ""}
                    </td>
                  );
                })}
                {!disabled && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {!disabled && (allowLinkExisting || allowCreateNew) && (
        <div className="flex flex-wrap items-center gap-2">
          {allowLinkExisting && parentApp && parentModel && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="o2m-select-existing-btn"
              onClick={() => setPickerOpen(true)}
              className="gap-1.5"
            >
              <ListPlus className="h-4 w-4" aria-hidden="true" />
              <span>{t("records.relations.selectExisting")}</span>
            </Button>
          )}
          {allowCreateNew && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={`o2m-add-${field.apiName}`}
              onClick={handleAddRow}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t("records.relations.addLine")}</span>
            </Button>
          )}
        </div>
      )}

      {allowLinkExisting && parentApp && parentModel && (
        <RelationPickerModal
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          companyCode={companyCode}
          companyId={companyId}
          parentApp={parentApp}
          parentModel={parentModel}
          fieldApiName={field.apiName}
          fieldLabel={field.label}
          parentId={initialRecord?.id ?? null}
          dynamicDomain={dynamicDomain}
          alreadySelectedIds={alreadySelectedIds}
          onConfirm={handleConfirmLinked}
        />
      )}
    </div>
  );
}
