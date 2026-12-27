import type {
  AggregateQueryInput,
  AggregateResult,
  CatalogModel,
  DashboardWidget,
} from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, PieChart, Table2 } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useInRouterContext } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { runAggregate } from "@/lib/api/analytics";
import { queryKeys } from "@/lib/query-keys";
import {
  computeBarChartItems,
  computeDonutSlices,
  formatAggregateMetric,
  resolveAggregateGroupLabel,
} from "./chart-helpers";

export function buildKpiDrillDownUrl(companyCode: string, widget: DashboardWidget): string {
  const base = `/c/${encodeURIComponent(companyCode)}/apps/${encodeURIComponent(widget.appApiName)}/${encodeURIComponent(widget.modelApiName)}`;
  const filter = widget.query?.filter;
  if (!filter) {
    return base;
  }
  return `${base}?domain=${encodeURIComponent(JSON.stringify(filter))}`;
}

export function resolveGroupByHeaderLabel(
  groupBy: string,
  model?: Pick<CatalogModel, "fields">,
  explicitLabel?: string,
): string {
  if (explicitLabel && explicitLabel.trim().length > 0) {
    return explicitLabel.trim();
  }
  const catalogField = model?.fields.find((f) => f.apiName === groupBy);
  if (catalogField?.label && catalogField.label.trim().length > 0) {
    return catalogField.label.trim();
  }
  const stripped = groupBy.endsWith("_id") ? groupBy.slice(0, -3) : groupBy;
  return stripped
    .split("_")
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export interface DashboardWidgetCardProps {
  widget: DashboardWidget;
  companyId: string | null;
  companyCode?: string;
  initialData?: AggregateResult;
  model?: Pick<CatalogModel, "fields">;
  groupByLabel?: string;
}

export function DashboardWidgetCard({
  widget,
  companyId,
  companyCode = "default",
  initialData,
  model,
  groupByLabel,
}: DashboardWidgetCardProps): ReactElement {
  const { t } = useTranslation();
  const inRouter = useInRouterContext();
  const [showTable, setShowTable] = useState(false);

  const queryInput = useMemo<AggregateQueryInput>(() => {
    const metrics =
      widget.type === "table" && widget.metrics && widget.metrics.length > 0
        ? widget.metrics
        : [widget.metric];
    const groupBy = widget.groupBy
      ? [
          {
            field: widget.groupBy,
            ...(widget.dateBucket ? { dateBucket: widget.dateBucket } : {}),
          },
        ]
      : [];
    return {
      groupBy,
      metrics,
      limit: widget.limit ?? 20,
      ...(widget.query?.filter ? { filter: widget.query.filter } : {}),
      ...(widget.type === "bar" || widget.type === "donut"
        ? { sort: [{ by: widget.metric.alias, dir: "desc" as const }] }
        : {}),
    };
  }, [widget]);

  const query = useQuery({
    queryKey: queryKeys.data.aggregate(
      companyCode,
      widget.appApiName,
      widget.modelApiName,
      queryInput as unknown as Record<string, unknown>,
    ),
    queryFn: () => runAggregate(widget.appApiName, widget.modelApiName, queryInput, companyId),
    enabled: initialData === undefined,
    initialData,
  });

  const result = query.data;
  const rows = result?.rows ?? [];
  const groupLabels = useMemo<Readonly<Record<string, string>> | undefined>(() => {
    if (!result || typeof result !== "object" || !("groupLabels" in result)) {
      return undefined;
    }
    const raw = (result as { groupLabels?: unknown }).groupLabels;
    if (!raw || typeof raw !== "object") {
      return undefined;
    }
    if (widget.groupBy && widget.groupBy in raw) {
      const nested = (raw as Record<string, unknown>)[widget.groupBy];
      if (nested && typeof nested === "object") {
        return nested as Record<string, string>;
      }
    }
    return raw as Record<string, string>;
  }, [result, widget.groupBy]);
  const isChart = widget.type === "bar" || widget.type === "donut";
  const displayMetrics =
    widget.type === "table" && widget.metrics && widget.metrics.length > 0
      ? widget.metrics
      : [widget.metric];

  const renderDataTable = (): ReactElement => {
    if (rows.length === 0) {
      return <p className="text-sm text-muted-foreground">{t("dashboards.widget.noData")}</p>;
    }
    return (
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-start text-xs font-medium text-muted-foreground">
              {widget.groupBy && (
                <th className="py-2 pe-3 text-start">
                  {resolveGroupByHeaderLabel(widget.groupBy, model, groupByLabel)}
                </th>
              )}
              {displayMetrics.map((m) => (
                <th key={m.alias} className="py-2 pe-3 text-start">
                  {m.alias}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row, idx) => (
              <tr key={idx}>
                {widget.groupBy && (
                  <td className="py-2 pe-3 font-medium">
                    {resolveAggregateGroupLabel(row, widget.groupBy, groupLabels)}
                  </td>
                )}
                {displayMetrics.map((m) => (
                  <td key={m.alias} className="py-2 pe-3 tabular-nums">
                    {formatAggregateMetric(row[m.alias])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const renderContent = (): ReactElement => {
    if (query.isLoading) {
      return <p className="text-sm text-muted-foreground">{t("common.loading")}</p>;
    }
    if (query.isError) {
      return <p className="text-sm text-destructive">{t("dashboards.widget.loadError")}</p>;
    }

    if (widget.type === "kpi") {
      const firstRow = rows[0];
      const value = firstRow ? firstRow[widget.metric.alias] : null;
      const metricExpr = widget.metric.field
        ? `${widget.metric.fn}(${widget.metric.field})`
        : widget.metric.fn;
      const kpiSubtitle = `${widget.modelApiName} · ${metricExpr}`;
      const kpiBody = (
        <div className="space-y-1">
          <p className="text-3xl font-bold tracking-tight tabular-nums">
            {formatAggregateMetric(value)}
          </p>
          <p className="text-xs text-muted-foreground">{kpiSubtitle}</p>
        </div>
      );
      if (widget.appApiName && widget.modelApiName) {
        const drillDownUrl = buildKpiDrillDownUrl(companyCode, widget);
        const linkClass =
          "block rounded-md transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
        if (inRouter) {
          return (
            <Link
              to={drillDownUrl}
              data-testid={`dashboard-kpi-link-${widget.id}`}
              className={linkClass}
            >
              {kpiBody}
            </Link>
          );
        }
        return (
          <a
            href={drillDownUrl}
            data-testid={`dashboard-kpi-link-${widget.id}`}
            className={linkClass}
          >
            {kpiBody}
          </a>
        );
      }
      return kpiBody;
    }

    if (widget.type === "table" || showTable) {
      return renderDataTable();
    }

    if (rows.length === 0) {
      return <p className="text-sm text-muted-foreground">{t("dashboards.widget.noData")}</p>;
    }

    if (widget.type === "bar") {
      const items = computeBarChartItems(rows, widget.groupBy, widget.metric.alias, groupLabels);
      const rowHeight = 28;
      const svgHeight = Math.max(80, items.length * rowHeight + 12);
      return (
        <div className="space-y-2">
          <svg
            role="img"
            aria-label={widget.title}
            viewBox={`0 0 400 ${svgHeight}`}
            className="w-full overflow-visible"
          >
            <title>{widget.title}</title>
            {items.map((item, idx) => {
              const y = idx * rowHeight + 6;
              const barWidth = Math.max(2, (item.pct / 100) * 210);
              const tooltipText = `${item.label}: ${item.formattedValue}`;
              return (
                <g key={`${item.label}-${idx}`} transform={`translate(0, ${y})`}>
                  <text x="0" y="14" className="fill-current text-[11px] text-foreground">
                    {item.label.slice(0, 18)}
                  </text>
                  <rect x="120" y="2" width={barWidth} height="18" rx="3" fill={item.color}>
                    <title>{tooltipText}</title>
                  </rect>
                  <text
                    x={126 + barWidth}
                    y="14"
                    className="fill-current text-[11px] font-medium text-muted-foreground"
                  >
                    {item.formattedValue}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      );
    }

    // Donut chart
    const slices = computeDonutSlices(rows, widget.groupBy, widget.metric.alias, groupLabels);
    if (slices.length === 0) {
      return <p className="text-sm text-muted-foreground">{t("dashboards.widget.noData")}</p>;
    }
    return (
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <svg
          role="img"
          aria-label={widget.title}
          viewBox="0 0 200 200"
          className="h-44 w-44 shrink-0"
        >
          <title>{widget.title}</title>
          {slices.map((slice, idx) => {
            const sliceTitle = `${slice.label}: ${slice.formattedValue} (${slice.percentage}%)`;
            return (
              <path key={`${slice.label}-${idx}`} d={slice.pathD} fill={slice.color}>
                <title>{sliceTitle}</title>
              </path>
            );
          })}
        </svg>
        <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
          {slices.map((slice, idx) => {
            const sliceDisplay = `${slice.formattedValue} (${slice.percentage}%)`;
            return (
              <li key={`${slice.label}-${idx}`} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{slice.label}</span>
                </span>
                <span className="shrink-0 font-medium tabular-nums">{sliceDisplay}</span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="text-base font-semibold">{widget.title}</CardTitle>
        {isChart && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={showTable}
            onClick={() => setShowTable((prev) => !prev)}
          >
            {showTable ? (
              <>
                {widget.type === "bar" ? (
                  <BarChart3 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <PieChart className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                )}
                {t("dashboards.widget.viewChart")}
              </>
            ) : (
              <>
                <Table2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                {t("dashboards.widget.viewDataTable")}
              </>
            )}
          </Button>
        )}
      </CardHeader>
      <CardContent>{renderContent()}</CardContent>
    </Card>
  );
}
