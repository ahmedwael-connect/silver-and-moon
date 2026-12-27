import type { AggregateCellValue, AggregateRow, DashboardWidget } from "@erp/shared";
import { formatDecimalString } from "@/features/records/format";

export const CHART_PALETTE = [
  "#2563eb", // blue-600
  "#059669", // emerald-600
  "#d97706", // amber-600
  "#7c3aed", // violet-600
  "#dc2626", // red-600
  "#0891b2", // cyan-600
  "#db2777", // pink-600
  "#4f46e5", // indigo-600
] as const;

export interface BarChartItem {
  label: string;
  rawValue: number;
  formattedValue: string;
  pct: number;
  color: string;
}

export interface DonutSlice {
  label: string;
  rawValue: number;
  formattedValue: string;
  percentage: number;
  startAngle: number;
  endAngle: number;
  pathD: string;
  color: string;
}

export function formatAggregateMetric(value: AggregateCellValue | undefined): string {
  if (value === null || value === undefined) {
    return "—";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return "—";
    }
    const hasFraction = !Number.isInteger(value);
    return value.toLocaleString("en-US", {
      ...(hasFraction ? { minimumFractionDigits: 2 } : {}),
      maximumFractionDigits: 2,
    });
  }
  if (/^-?\d+(\.\d+)?$/.test(value)) {
    const trimmed = value.trim();
    const dotIndex = trimmed.indexOf(".");
    if (dotIndex >= 0) {
      const num = Number(trimmed);
      if (Number.isFinite(num)) {
        return num.toLocaleString("en-US", {
          minimumFractionDigits: Math.min(2, trimmed.length - dotIndex - 1),
          maximumFractionDigits: 2,
        });
      }
    }
    return formatDecimalString(trimmed);
  }
  return value;
}

export function resolveAggregateGroupLabel(
  row: AggregateRow,
  groupField: string | undefined,
  groupLabels?: Readonly<Record<string, string>>,
): string {
  if (!groupField) {
    return "(empty)";
  }
  const directLabel = row.label ?? row.groupLabel ?? row[`${groupField}_label`];
  if (typeof directLabel === "string" && directLabel.trim().length > 0) {
    return directLabel;
  }
  const rawCell = row[groupField];
  if (rawCell === null || rawCell === undefined || rawCell === "") {
    return "(empty)";
  }
  const rawKey = String(rawCell);
  const mapped = groupLabels?.[rawKey];
  if (typeof mapped === "string" && mapped.trim().length > 0) {
    return mapped;
  }
  return rawKey;
}

function toChartNumber(value: AggregateCellValue | undefined): number {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  if (typeof value === "string") {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  return 0;
}

export function computeBarChartItems(
  rows: ReadonlyArray<AggregateRow>,
  groupField: string | undefined,
  metricAlias: string,
  groupLabels?: Readonly<Record<string, string>>,
): BarChartItem[] {
  const values = rows.map((row) => toChartNumber(row[metricAlias]));
  const maxVal = Math.max(0, ...values);

  return rows.map((row, idx) => {
    const rawCell = row[metricAlias];
    const rawValue = values[idx] ?? 0;
    const label = resolveAggregateGroupLabel(row, groupField, groupLabels);

    return {
      label,
      rawValue,
      formattedValue: formatAggregateMetric(rawCell),
      pct: maxVal > 0 ? Math.round((rawValue / maxVal) * 1000) / 10 : 0,
      color: CHART_PALETTE[idx % CHART_PALETTE.length] ?? "#2563eb",
    };
  });
}

function polarToCartesian(
  cx: number,
  cy: number,
  r: number,
  angleDeg: number,
): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const clampedEnd = endAngle - startAngle >= 360 ? startAngle + 359.99 : endAngle;
  const outerStart = polarToCartesian(cx, cy, outerR, clampedEnd);
  const outerEnd = polarToCartesian(cx, cy, outerR, startAngle);
  const innerStart = polarToCartesian(cx, cy, innerR, clampedEnd);
  const innerEnd = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = clampedEnd - startAngle <= 180 ? "0" : "1";

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 0 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 1 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export function computeDonutSlices(
  rows: ReadonlyArray<AggregateRow>,
  groupField: string | undefined,
  metricAlias: string,
  groupLabels?: Readonly<Record<string, string>>,
): DonutSlice[] {
  const values = rows.map((row) => toChartNumber(row[metricAlias]));
  const total = values.reduce((acc, v) => acc + v, 0);
  if (total <= 0) {
    return [];
  }

  let currentAngle = 0;
  const slices: DonutSlice[] = [];

  for (let idx = 0; idx < rows.length; idx += 1) {
    const row = rows[idx];
    if (!row) continue;
    const rawValue = values[idx] ?? 0;
    if (rawValue <= 0) continue;

    const fraction = rawValue / total;
    const sweep = fraction * 360;
    const startAngle = currentAngle;
    const endAngle = currentAngle + sweep;
    currentAngle = endAngle;

    const label = resolveAggregateGroupLabel(row, groupField, groupLabels);

    slices.push({
      label,
      rawValue,
      formattedValue: formatAggregateMetric(row[metricAlias]),
      percentage: Math.round(fraction * 1000) / 10,
      startAngle,
      endAngle,
      pathD: describeDonutArc(100, 100, 84, 52, startAngle, endAngle),
      color: CHART_PALETTE[idx % CHART_PALETTE.length] ?? "#2563eb",
    });
  }

  return slices;
}

export interface WidgetFormValidationResult {
  ok: boolean;
  errorKey?: string;
}

export function validateDashboardWidgetForm(
  widget: Partial<DashboardWidget>,
): WidgetFormValidationResult {
  if (!widget.title || widget.title.trim().length === 0) {
    return { ok: false, errorKey: "dashboards.validation.titleRequired" };
  }
  if (!widget.appApiName || !widget.modelApiName) {
    return { ok: false, errorKey: "dashboards.validation.modelRequired" };
  }
  if (!widget.metric || !widget.metric.alias) {
    return { ok: false, errorKey: "dashboards.validation.metricRequired" };
  }
  if (widget.metric.fn !== "count" && !widget.metric.field) {
    return { ok: false, errorKey: "dashboards.validation.metricFieldRequired" };
  }
  if ((widget.type === "bar" || widget.type === "donut") && !widget.groupBy) {
    return { ok: false, errorKey: "dashboards.validation.groupByRequired" };
  }
  return { ok: true };
}
