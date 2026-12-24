import {
  type ArchivedFilter,
  type CatalogField,
  type CatalogModel,
  type FilterNode,
  PIVOT_DATE_BUCKETS,
  PIVOT_MEASURE_FNS,
  type PivotDateBucket,
  type PivotMeasureFn,
  type PivotResult,
} from "@erp/shared";
import { Download, Loader2 } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { queryModelPivot } from "@/lib/api/data";

export interface PivotMatrixViewProps {
  model: CatalogModel;
  appApiName: string;
  companyId: string | null;
  filter?: FilterNode | null;
  archived?: ArchivedFilter;
  onDrillDown?: (filter: FilterNode) => void;
}

const UNASSIGNED_KEY = "__null__";

function formatMetricNumber(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function escapeCsvCell(raw: string): string {
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function buildPivotCsv(
  result: PivotResult,
  rowHeaderLabel: string,
  totalLabel: string,
  unassignedLabel: string,
): string {
  const cellMap = new Map<string, number | null>();
  for (const c of result.cells) {
    cellMap.set(`${c.rowKey}::${c.colKey ?? ""}`, c.value);
  }
  const hasCols = result.cols.length > 0;
  const header = [
    rowHeaderLabel,
    ...(hasCols ? result.cols.map((c) => c.label || unassignedLabel) : []),
    totalLabel,
  ];
  const lines: string[] = [header.map(escapeCsvCell).join(",")];

  for (const r of result.rows) {
    const rLabel = r.label || unassignedLabel;
    const rowVals = hasCols
      ? result.cols.map((c) => {
          const v = cellMap.get(`${r.key}::${c.key}`);
          return v === null || v === undefined ? "" : String(v);
        })
      : [];
    const rTot = result.rowTotals[r.key];
    lines.push(
      [rLabel, ...rowVals, rTot === null || rTot === undefined ? "" : String(rTot)]
        .map(escapeCsvCell)
        .join(","),
    );
  }

  const grandRow = [
    totalLabel,
    ...(hasCols
      ? result.cols.map((c) => {
          const v = result.colTotals[c.key];
          return v === null || v === undefined ? "" : String(v);
        })
      : []),
    result.grandTotal === null || result.grandTotal === undefined ? "" : String(result.grandTotal),
  ];
  lines.push(grandRow.map(escapeCsvCell).join(","));

  return `\uFEFF${lines.join("\r\n")}`;
}

export function PivotMatrixView({
  model,
  appApiName,
  companyId,
  filter,
  archived = "active",
  onDrillDown,
}: PivotMatrixViewProps): ReactElement {
  const { t } = useTranslation();

  const dimensionFields = useMemo(
    () =>
      model.fields.filter(
        (f) =>
          f.type === "select" ||
          f.type === "many_to_one" ||
          f.type === "date" ||
          f.type === "datetime" ||
          f.type === "boolean" ||
          f.type === "text",
      ),
    [model.fields],
  );

  const numericFields = useMemo(
    () => model.fields.filter((f) => f.type === "number" || f.type === "decimal"),
    [model.fields],
  );

  const [rowField, setRowField] = useState<string>(dimensionFields[0]?.apiName ?? "");
  const [colField, setColField] = useState<string>(dimensionFields[1]?.apiName ?? "");
  const [dateBucket, setDateBucket] = useState<PivotDateBucket>("month");
  const [measureFn, setMeasureFn] = useState<PivotMeasureFn>(
    numericFields.length > 0 ? "sum" : "count",
  );
  const [measureField, setMeasureField] = useState<string>(numericFields[0]?.apiName ?? "");

  const [result, setResult] = useState<PivotResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const rowFieldMeta: CatalogField | undefined = dimensionFields.find(
    (f) => f.apiName === rowField,
  );
  const colFieldMeta: CatalogField | undefined = dimensionFields.find(
    (f) => f.apiName === colField,
  );
  const isDateDim =
    rowFieldMeta?.type === "date" ||
    rowFieldMeta?.type === "datetime" ||
    colFieldMeta?.type === "date" ||
    colFieldMeta?.type === "datetime";

  useEffect(() => {
    if (!rowField) return;
    if (measureFn !== "count" && !measureField) return;

    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    const rowIsDate = rowFieldMeta?.type === "date" || rowFieldMeta?.type === "datetime";
    const colIsDate = colFieldMeta?.type === "date" || colFieldMeta?.type === "datetime";

    queryModelPivot(
      {
        companyId,
        app: appApiName,
        model: model.apiName,
        query: {
          row: {
            field: rowField,
            ...(rowIsDate ? { dateBucket } : {}),
          },
          ...(colField && colField !== rowField
            ? {
                col: {
                  field: colField,
                  ...(colIsDate ? { dateBucket } : {}),
                },
              }
            : {}),
          measure: {
            fn: measureFn,
            ...(measureFn !== "count" && measureField ? { field: measureField } : {}),
          },
          ...(filter ? { filter } : {}),
          archived,
          limit: 100,
        },
      },
      controller.signal,
    )
      .then((res) => {
        setResult(res);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setErrorMsg(err instanceof Error ? err.message : t("pivot.loadError"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [
    appApiName,
    archived,
    colField,
    colFieldMeta?.type,
    companyId,
    dateBucket,
    filter,
    measureField,
    measureFn,
    model.apiName,
    rowField,
    rowFieldMeta?.type,
    t,
  ]);

  const cellMap = useMemo(() => {
    const map = new Map<string, { value: number | null; count: number }>();
    if (!result) return map;
    for (const c of result.cells) {
      map.set(`${c.rowKey}::${c.colKey ?? ""}`, { value: c.value, count: c.count });
    }
    return map;
  }, [result]);

  const handleExportCsv = (): void => {
    if (!result) return;
    const csv = buildPivotCsv(
      result,
      rowFieldMeta?.label ?? rowField,
      t("pivot.total"),
      t("groupedList.unassigned"),
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${model.apiName}-pivot.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleCellDrillDown = (rowKey: string, colKey: string | null): void => {
    if (!onDrillDown) return;
    const conds: FilterNode[] = [];
    if (filter) conds.push(filter);
    if (rowFieldMeta?.type !== "date" && rowFieldMeta?.type !== "datetime") {
      const coercedRowValue: string | boolean =
        rowFieldMeta?.type === "boolean" ? rowKey === "true" : rowKey;
      conds.push(
        rowKey === UNASSIGNED_KEY
          ? { field: rowField, op: "isnull", value: true }
          : { field: rowField, op: "eq", value: coercedRowValue },
      );
    }
    if (
      colKey !== null &&
      colField &&
      colFieldMeta?.type !== "date" &&
      colFieldMeta?.type !== "datetime"
    ) {
      const coercedColValue: string | boolean =
        colFieldMeta?.type === "boolean" ? colKey === "true" : colKey;
      conds.push(
        colKey === UNASSIGNED_KEY
          ? { field: colField, op: "isnull", value: true }
          : { field: colField, op: "eq", value: coercedColValue },
      );
    }
    if (conds.length === 1 && conds[0]) {
      onDrillDown(conds[0]);
    } else if (conds.length > 1) {
      onDrillDown({ and: conds });
    }
  };

  return (
    <div className="space-y-3" data-testid="pivot-matrix-view">
      {/* Controls bar */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-3 shadow-xs">
        <div className="flex flex-col gap-1">
          <label htmlFor="pivot-row-select" className="text-xs font-medium text-muted-foreground">
            {t("pivot.rowAxis")}
          </label>
          <select
            id="pivot-row-select"
            data-testid="pivot-row-select"
            value={rowField}
            onChange={(e) => setRowField(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            {dimensionFields.map((f) => (
              <option key={f.apiName} value={f.apiName}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="pivot-col-select" className="text-xs font-medium text-muted-foreground">
            {t("pivot.colAxis")}
          </label>
          <select
            id="pivot-col-select"
            data-testid="pivot-col-select"
            value={colField}
            onChange={(e) => setColField(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            <option value="">{t("pivot.noneOption")}</option>
            {dimensionFields
              .filter((f) => f.apiName !== rowField)
              .map((f) => (
                <option key={f.apiName} value={f.apiName}>
                  {f.label}
                </option>
              ))}
          </select>
        </div>

        {isDateDim && (
          <div className="flex flex-col gap-1">
            <label
              htmlFor="pivot-bucket-select"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("pivot.dateBucket")}
            </label>
            <select
              id="pivot-bucket-select"
              data-testid="pivot-bucket-select"
              value={dateBucket}
              onChange={(e) => setDateBucket(e.target.value as PivotDateBucket)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
            >
              {PIVOT_DATE_BUCKETS.map((b) => (
                <option key={b} value={b}>
                  {t(`pivot.bucket.${b}`)}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label
            htmlFor="pivot-measure-fn-select"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("pivot.measure")}
          </label>
          <select
            id="pivot-measure-fn-select"
            data-testid="pivot-measure-fn-select"
            value={measureFn}
            onChange={(e) => setMeasureFn(e.target.value as PivotMeasureFn)}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            {PIVOT_MEASURE_FNS.map((fn) => (
              <option key={fn} value={fn} disabled={fn !== "count" && numericFields.length === 0}>
                {t(`pivot.fn.${fn}`)}
              </option>
            ))}
          </select>
        </div>

        {measureFn !== "count" && numericFields.length > 0 && (
          <div className="flex flex-col gap-1">
            <label
              htmlFor="pivot-measure-field-select"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("pivot.measureField")}
            </label>
            <select
              id="pivot-measure-field-select"
              data-testid="pivot-measure-field-select"
              value={measureField}
              onChange={(e) => setMeasureField(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
            >
              {numericFields.map((f) => (
                <option key={f.apiName} value={f.apiName}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="ms-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="pivot-export-csv-btn"
            disabled={!result || result.rows.length === 0}
            onClick={handleExportCsv}
            className="h-8 gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("pivot.exportCsv")}</span>
          </Button>
        </div>
      </div>

      {loading && (
        <div
          className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card p-8 text-sm text-muted-foreground"
          data-testid="pivot-loading"
        >
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>{t("pivot.loading")}</span>
        </div>
      )}

      {!loading && errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
          data-testid="pivot-error"
        >
          {errorMsg}
        </div>
      )}

      {!loading && !errorMsg && result && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
          <table className="w-full border-collapse text-sm" data-testid="pivot-table">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <th className="sticky start-0 top-0 z-20 bg-muted px-4 py-2.5 text-start text-xs font-semibold text-foreground">
                  {rowFieldMeta?.label ?? rowField}
                </th>
                {result.cols.map((col) => (
                  <th
                    key={col.key}
                    className="sticky top-0 z-10 whitespace-nowrap bg-muted/50 px-4 py-2.5 text-end text-xs font-semibold text-foreground"
                  >
                    {col.label || t("groupedList.unassigned")}
                  </th>
                ))}
                <th className="sticky top-0 z-10 whitespace-nowrap bg-muted px-4 py-2.5 text-end text-xs font-semibold text-foreground">
                  {t("pivot.total")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {result.rows.map((row) => (
                <tr key={row.key} className="hover:bg-accent/30">
                  <th
                    scope="row"
                    className="sticky start-0 z-10 bg-card px-4 py-2 text-start text-xs font-medium text-foreground"
                  >
                    {row.label || t("groupedList.unassigned")}
                  </th>
                  {result.cols.map((col) => {
                    const cell = cellMap.get(`${row.key}::${col.key}`);
                    const display = formatMetricNumber(cell?.value);
                    return (
                      <td key={col.key} className="px-4 py-2 text-end tabular-nums">
                        {cell && onDrillDown ? (
                          <button
                            type="button"
                            data-testid={`pivot-cell-${row.key}-${col.key}`}
                            onClick={() => handleCellDrillDown(row.key, col.key)}
                            className="rounded px-1.5 py-0.5 text-xs font-medium text-foreground hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {display}
                          </button>
                        ) : (
                          <span className="text-xs text-muted-foreground">{display}</span>
                        )}
                      </td>
                    );
                  })}
                  <td
                    data-testid={`pivot-row-total-${row.key}`}
                    className="bg-muted/20 px-4 py-2 text-end text-xs font-semibold tabular-nums text-foreground"
                  >
                    {formatMetricNumber(result.rowTotals[row.key])}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/50 font-semibold">
                <th
                  scope="row"
                  className="sticky start-0 z-10 bg-muted/50 px-4 py-2.5 text-start text-xs font-semibold text-foreground"
                >
                  {t("pivot.total")}
                </th>
                {result.cols.map((col) => (
                  <td
                    key={col.key}
                    data-testid={`pivot-col-total-${col.key}`}
                    className="px-4 py-2.5 text-end text-xs font-semibold tabular-nums text-foreground"
                  >
                    {formatMetricNumber(result.colTotals[col.key])}
                  </td>
                ))}
                <td
                  data-testid="pivot-grand-total"
                  className="bg-muted px-4 py-2.5 text-end text-xs font-bold tabular-nums text-foreground"
                >
                  {formatMetricNumber(result.grandTotal)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
