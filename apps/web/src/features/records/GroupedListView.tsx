import {
  type AggregateMetricItem,
  type ArchivedFilter,
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  extractSelectOptions,
  type FilterNode,
} from "@erp/shared";
import { ChevronDown, ChevronRight, Eye, Loader2 } from "lucide-react";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { runAggregate } from "@/lib/api/analytics";
import { fetchRecordList } from "@/lib/api/data";
import { cn } from "@/lib/utils";
import { getRecordDisplayLabel } from "./display-field";
import { formatDecimalString } from "./format";

export interface GroupedListViewProps {
  model: CatalogModel;
  appApiName: string;
  companyId: string | null;
  groupByFields: readonly string[];
  visibleColumns: readonly CatalogField[];
  filter?: FilterNode | null;
  archived?: ArchivedFilter;
  refreshKey?: number;
  onRowClick: (record: DataRecord) => void;
  onPreviewRow?: (record: DataRecord) => void;
}

interface GroupBucket {
  key: string;
  field: string;
  rawValue: string | number | boolean | null;
  label: string;
  count: number;
  subtotals: Record<string, number | string | null>;
}

const UNASSIGNED_SENTINEL = "__unassigned__";

function formatGroupValueLabel(
  field: CatalogField | undefined,
  raw: unknown,
  unassignedLabel: string,
): string {
  if (raw === null || raw === undefined || raw === "") {
    return unassignedLabel;
  }
  if (field?.type === "select") {
    const opts = extractSelectOptions(field.config);
    const match = opts.find((o) => o.value === String(raw));
    if (match) return match.label;
  }
  return String(raw);
}

function buildCombinedFilter(
  baseFilter: FilterNode | null | undefined,
  conditions: ReadonlyArray<{ field: string; value: string | number | boolean | null }>,
): FilterNode | null {
  const leaves: FilterNode[] = conditions.map((c) =>
    c.value === null
      ? { field: c.field, op: "isnull", value: true }
      : { field: c.field, op: "eq", value: c.value },
  );
  if (baseFilter) {
    return { and: [baseFilter, ...leaves] };
  }
  if (leaves.length === 1 && leaves[0]) {
    return leaves[0];
  }
  return leaves.length > 0 ? { and: leaves } : null;
}

function formatSubtotal(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "number") {
    return Number.isFinite(val) ? val.toLocaleString(undefined, { maximumFractionDigits: 2 }) : "—";
  }
  return formatDecimalString(val);
}

function formatCellValue(record: DataRecord, field: CatalogField): string {
  const val = record[field.apiName];
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "object" && !Array.isArray(val)) {
    return getRecordDisplayLabel(val as Record<string, unknown>);
  }
  if (field.type === "decimal") {
    return formatDecimalString(String(val));
  }
  if (field.type === "number" && typeof val === "number") {
    return val.toLocaleString();
  }
  return String(val);
}

export function GroupedListView({
  model,
  appApiName,
  companyId,
  groupByFields,
  visibleColumns,
  filter,
  archived = "active",
  refreshKey = 0,
  onRowClick,
  onPreviewRow,
}: GroupedListViewProps): ReactElement {
  const { t } = useTranslation();
  const loadGenRef = useRef(0);
  const level1Field = groupByFields[0] ?? "";
  const level2Field = groupByFields[1] ?? "";
  const hasLevel2 = Boolean(level2Field && level2Field !== level1Field);

  const fieldByApiName = useMemo(
    () => new Map(model.fields.map((f) => [f.apiName, f])),
    [model.fields],
  );

  const numericColumns = useMemo(
    () => visibleColumns.filter((f) => f.type === "number" || f.type === "decimal"),
    [visibleColumns],
  );

  const [level1Groups, setLevel1Groups] = useState<GroupBucket[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [expandedL1, setExpandedL1] = useState<Set<string>>(new Set());
  const [expandedL2, setExpandedL2] = useState<Set<string>>(new Set());

  const [level2ByL1, setLevel2ByL1] = useState<Record<string, GroupBucket[]>>({});
  const [rowsByKey, setRowsByKey] = useState<Record<string, DataRecord[]>>({});
  const [loadingKeys, setLoadingKeys] = useState<Set<string>>(new Set());

  const metrics: AggregateMetricItem[] = useMemo(() => {
    const items: AggregateMetricItem[] = [{ fn: "count", alias: "row_count" }];
    for (const numCol of numericColumns) {
      items.push({ fn: "sum", field: numCol.apiName, alias: `sum_${numCol.apiName}` });
    }
    return items.slice(0, 10);
  }, [numericColumns]);

  const toBuckets = useCallback(
    (
      rows: ReadonlyArray<Record<string, string | number | boolean | null>>,
      fieldApiName: string,
      prefix: string,
    ): GroupBucket[] => {
      const fMeta = fieldByApiName.get(fieldApiName);
      const unassignedLabel = t("groupedList.unassigned");
      return rows.map((row) => {
        const rawVal = row[fieldApiName] ?? null;
        const keyPart = rawVal === null ? UNASSIGNED_SENTINEL : String(rawVal);
        const subtotals: Record<string, number | string | null> = {};
        for (const numCol of numericColumns) {
          const v = row[`sum_${numCol.apiName}`];
          subtotals[numCol.apiName] = typeof v === "number" || typeof v === "string" ? v : null;
        }
        return {
          key: prefix ? `${prefix}::${keyPart}` : keyPart,
          field: fieldApiName,
          rawValue: rawVal,
          label: formatGroupValueLabel(fMeta, rawVal, unassignedLabel),
          count: typeof row.row_count === "number" ? row.row_count : Number(row.row_count ?? 0),
          subtotals,
        };
      });
    },
    [fieldByApiName, numericColumns, t],
  );

  useEffect(() => {
    if (!level1Field) return;
    let cancelled = false;
    loadGenRef.current += 1;
    setLoading(true);
    setErrorMsg(null);
    setExpandedL1(new Set());
    setExpandedL2(new Set());
    setLevel2ByL1({});
    setRowsByKey({});

    runAggregate(
      appApiName,
      model.apiName,
      {
        groupBy: [{ field: level1Field }],
        metrics,
        ...(filter ? { filter } : {}),
        archived,
        limit: 100,
      },
      companyId,
    )
      .then((res) => {
        if (cancelled) return;
        setLevel1Groups(toBuckets(res.rows, level1Field, ""));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : t("groupedList.loadError"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    appApiName,
    archived,
    companyId,
    filter,
    level1Field,
    metrics,
    model.apiName,
    refreshKey,
    t,
    toBuckets,
  ]);

  const loadRows = useCallback(
    async (
      key: string,
      conditions: ReadonlyArray<{ field: string; value: string | number | boolean | null }>,
    ) => {
      const gen = loadGenRef.current;
      setLoadingKeys((prev) => new Set(prev).add(key));
      setErrorMsg(null);
      try {
        const expand = model.fields
          .filter((f) => f.type === "many_to_one" && f.relation?.targetReadable)
          .map((f) => f.apiName);
        const res = await fetchRecordList({
          companyId,
          app: appApiName,
          model: model.apiName,
          ...(expand.length > 0 ? { expand } : {}),
          filter: buildCombinedFilter(filter, conditions),
          limit: 50,
          offset: 0,
          withTotal: false,
          archived,
        });
        if (gen !== loadGenRef.current) return;
        setRowsByKey((prev) => ({ ...prev, [key]: res.data }));
      } catch (err: unknown) {
        if (gen !== loadGenRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : t("groupedList.loadError"));
      } finally {
        if (gen === loadGenRef.current) {
          setLoadingKeys((prev) => {
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
        }
      }
    },
    [appApiName, archived, companyId, filter, model.apiName, t],
  );

  const toggleL1 = async (bucket: GroupBucket): Promise<void> => {
    const isOpen = expandedL1.has(bucket.key);
    setExpandedL1((prev) => {
      const next = new Set(prev);
      if (isOpen) next.delete(bucket.key);
      else next.add(bucket.key);
      return next;
    });
    if (isOpen) return;

    if (hasLevel2) {
      if (level2ByL1[bucket.key]) return;
      const gen = loadGenRef.current;
      setLoadingKeys((prev) => new Set(prev).add(bucket.key));
      setErrorMsg(null);
      try {
        const res = await runAggregate(
          appApiName,
          model.apiName,
          {
            groupBy: [{ field: level2Field }],
            metrics,
            filter:
              buildCombinedFilter(filter, [{ field: level1Field, value: bucket.rawValue }]) ??
              undefined,
            archived,
            limit: 100,
          },
          companyId,
        );
        if (gen !== loadGenRef.current) return;
        setLevel2ByL1((prev) => ({
          ...prev,
          [bucket.key]: toBuckets(res.rows, level2Field, bucket.key),
        }));
      } catch (err: unknown) {
        if (gen !== loadGenRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : t("groupedList.loadError"));
      } finally {
        if (gen === loadGenRef.current) {
          setLoadingKeys((prev) => {
            const next = new Set(prev);
            next.delete(bucket.key);
            return next;
          });
        }
      }
    } else if (!rowsByKey[bucket.key]) {
      await loadRows(bucket.key, [{ field: level1Field, value: bucket.rawValue }]);
    }
  };

  const toggleL2 = async (l1: GroupBucket, l2: GroupBucket): Promise<void> => {
    const isOpen = expandedL2.has(l2.key);
    setExpandedL2((prev) => {
      const next = new Set(prev);
      if (isOpen) next.delete(l2.key);
      else next.add(l2.key);
      return next;
    });
    if (!isOpen && !rowsByKey[l2.key]) {
      await loadRows(l2.key, [
        { field: level1Field, value: l1.rawValue },
        { field: level2Field, value: l2.rawValue },
      ]);
    }
  };

  if (loading) {
    return (
      <div
        className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card p-8 text-sm text-muted-foreground"
        data-testid="grouped-list-loading"
      >
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>{t("groupedList.loading")}</span>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
        data-testid="grouped-list-error"
      >
        {errorMsg}
      </div>
    );
  }

  if (level1Groups.length === 0) {
    return (
      <div
        className="rounded-xl border border-border bg-card p-8 text-center text-sm text-muted-foreground"
        data-testid="grouped-list-empty"
      >
        {t("groupedList.empty")}
      </div>
    );
  }

  const renderRecordsRows = (records: readonly DataRecord[], indentClass: string): ReactElement => (
    <div className="divide-y divide-border/70 border-t border-border/70 bg-background/50">
      {records.map((rec) => (
        <div
          key={rec.id}
          data-testid={`grouped-row-${rec.id}`}
          onClick={() => onRowClick(rec)}
          className={cn(
            "flex cursor-pointer items-center gap-3 px-4 py-2 text-sm transition-colors hover:bg-accent/50",
            indentClass,
          )}
        >
          <div className="min-w-0 flex-1 grid grid-cols-1 gap-2 sm:grid-cols-3 md:grid-cols-4">
            {visibleColumns.slice(0, 4).map((col) => {
              const isNum = col.type === "number" || col.type === "decimal";
              return (
                <div
                  key={col.apiName}
                  className={cn(
                    "truncate",
                    isNum ? "text-end tabular-nums font-medium" : "text-start",
                  )}
                >
                  {formatCellValue(rec, col)}
                </div>
              );
            })}
          </div>
          {onPreviewRow && (
            <button
              type="button"
              aria-label={t("preview.openRowAria")}
              data-testid={`grouped-preview-${rec.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onPreviewRow(rec);
              }}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div
      className="overflow-hidden rounded-xl border border-border bg-card shadow-xs"
      data-testid="grouped-list-view"
    >
      <div className="divide-y divide-border">
        {level1Groups.map((l1) => {
          const isL1Open = expandedL1.has(l1.key);
          const isL1Loading = loadingKeys.has(l1.key);
          const l2Groups = level2ByL1[l1.key] ?? [];
          const l1Rows = rowsByKey[l1.key] ?? [];

          return (
            <div key={l1.key} data-testid={`group-l1-${l1.key}`}>
              <button
                type="button"
                aria-expanded={isL1Open}
                data-testid={`group-l1-toggle-${l1.key}`}
                onClick={() => void toggleL1(l1)}
                className="flex w-full items-center justify-between gap-3 bg-muted/40 px-4 py-2.5 text-start text-sm font-semibold hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {isL1Open ? (
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  ) : (
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate">{l1.label}</span>
                  <Badge variant="secondary" className="tabular-nums text-xs">
                    {l1.count}
                  </Badge>
                </div>
                {numericColumns.length > 0 && (
                  <div className="flex shrink-0 items-center gap-4 text-xs font-medium text-muted-foreground">
                    {numericColumns.slice(0, 3).map((numCol) => (
                      <div key={numCol.apiName} className="text-end tabular-nums">
                        <span className="me-1 text-[11px]">{numCol.label}</span>
                        <span className="text-foreground">
                          {formatSubtotal(l1.subtotals[numCol.apiName])}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </button>

              {isL1Open && isL1Loading && (
                <div className="flex items-center gap-2 px-8 py-3 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>{t("groupedList.loading")}</span>
                </div>
              )}

              {isL1Open && !isL1Loading && hasLevel2 && (
                <div className="divide-y divide-border/70 border-t border-border/70">
                  {l2Groups.map((l2) => {
                    const isL2Open = expandedL2.has(l2.key);
                    const isL2Loading = loadingKeys.has(l2.key);
                    const l2Rows = rowsByKey[l2.key] ?? [];
                    return (
                      <div key={l2.key} data-testid={`group-l2-${l2.key}`}>
                        <button
                          type="button"
                          aria-expanded={isL2Open}
                          data-testid={`group-l2-toggle-${l2.key}`}
                          onClick={() => void toggleL2(l1, l2)}
                          className="flex w-full items-center justify-between gap-3 bg-card py-2 ps-8 pe-4 text-start text-sm font-medium hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {isL2Open ? (
                              <ChevronDown
                                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                                aria-hidden="true"
                              />
                            ) : (
                              <ChevronRight
                                className="h-3.5 w-3.5 shrink-0 text-muted-foreground rtl:rotate-180"
                                aria-hidden="true"
                              />
                            )}
                            <span className="truncate">{l2.label}</span>
                            <Badge variant="outline" className="tabular-nums text-[11px]">
                              {l2.count}
                            </Badge>
                          </div>
                          {numericColumns.length > 0 && (
                            <div className="flex shrink-0 items-center gap-4 text-xs text-muted-foreground">
                              {numericColumns.slice(0, 3).map((numCol) => (
                                <div key={numCol.apiName} className="text-end tabular-nums">
                                  <span className="me-1 text-[11px]">{numCol.label}</span>
                                  <span className="text-foreground">
                                    {formatSubtotal(l2.subtotals[numCol.apiName])}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </button>
                        {isL2Open && isL2Loading && (
                          <div className="flex items-center gap-2 py-2.5 ps-12 pe-4 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>{t("groupedList.loading")}</span>
                          </div>
                        )}
                        {isL2Open && !isL2Loading && renderRecordsRows(l2Rows, "ps-12")}
                      </div>
                    );
                  })}
                </div>
              )}

              {isL1Open && !isL1Loading && !hasLevel2 && renderRecordsRows(l1Rows, "ps-8")}
            </div>
          );
        })}
      </div>
    </div>
  );
}
