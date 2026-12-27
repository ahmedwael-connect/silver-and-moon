import type { RecordStatItem, StatButtonAccent } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Clock,
  DollarSign,
  FileText,
  Layers,
  Link2,
  Package,
  Receipt,
  ShoppingCart,
  Tag,
  TrendingUp,
  Users,
} from "lucide-react";
import type { ComponentType, ReactElement } from "react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fetchRecordStats } from "@/lib/api/data";

export const MAX_VISIBLE_STAT_BUTTONS = 6;

const ICON_MAP: Record<string, ComponentType<{ className?: string; "aria-hidden"?: boolean }>> = {
  users: Users,
  file: FileText,
  package: Package,
  layers: Layers,
  chart: BarChart3,
  link: Link2,
  dollar: DollarSign,
  receipt: Receipt,
  cart: ShoppingCart,
  trending: TrendingUp,
  clock: Clock,
  tag: Tag,
  briefcase: Briefcase,
};

const ACCENT_ICON_CLASS: Record<StatButtonAccent, string> = {
  default: "bg-muted text-muted-foreground",
  primary: "bg-primary/10 text-primary",
  emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  rose: "bg-rose-500/15 text-rose-700 dark:text-rose-400",
  violet: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
};

const ACCENT_VALUE_CLASS: Record<StatButtonAccent, string> = {
  default: "text-foreground",
  primary: "text-primary",
  emerald: "text-emerald-700 dark:text-emerald-400",
  amber: "text-amber-700 dark:text-amber-400",
  rose: "text-rose-700 dark:text-rose-400",
  violet: "text-violet-700 dark:text-violet-400",
};

export interface SmartStatButtonsBarProps {
  companyCode: string;
  companyId: string | null;
  app: string;
  model: string;
  recordId: string;
  variant?: "bar" | "header";
}

export function buildStatButtonHref(
  companyCode: string,
  recordId: string,
  stat: RecordStatItem,
): string {
  const base = `/c/${encodeURIComponent(companyCode)}/apps/${encodeURIComponent(stat.app)}/${encodeURIComponent(stat.model)}`;
  if (stat.openSingleDirectly && stat.count === 1 && stat.singleRecordId) {
    return `${base}/${encodeURIComponent(stat.singleRecordId)}`;
  }

  const params = new URLSearchParams();
  params.set(
    "f",
    JSON.stringify({
      match: "all",
      conditions: [{ field: stat.filterField, op: "eq", value: recordId }],
    }),
  );
  if (stat.domain) {
    params.set("domain", JSON.stringify(stat.domain));
  }
  params.set("prefill", `${stat.filterField}:${recordId}`);
  return `${base}?${params.toString()}`;
}

export function formatStatMetricValue(stat: RecordStatItem): string {
  if ((stat.metric === "sum" || stat.metric === "avg") && stat.metricValue != null) {
    const val = stat.metricValue;
    switch (stat.metricFormat) {
      case "currency":
        return new Intl.NumberFormat(undefined, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(val);
      case "percent":
        return `${new Intl.NumberFormat(undefined, {
          maximumFractionDigits: 1,
        }).format(val)}%`;
      default:
        return new Intl.NumberFormat(undefined, {
          maximumFractionDigits: 2,
        }).format(val);
    }
  }
  return String(stat.count);
}

function isConfiguredStatButton(stat: RecordStatItem): boolean {
  return (
    (stat.metric !== undefined && stat.metric !== "count") ||
    (stat.accent !== undefined && stat.accent !== "default" && stat.accent !== "primary") ||
    stat.domain != null ||
    Boolean(stat.openSingleDirectly)
  );
}

/**
 * Prioritizes explicitly configured stat buttons and non-zero counts so the
 * top slots in the button box surface the most actionable metrics first.
 * Preserves relative order within the same priority tier.
 */
export function prioritizeStatButtons(stats: readonly RecordStatItem[]): RecordStatItem[] {
  return stats
    .map((stat, index) => {
      const configured = isConfiguredStatButton(stat);
      const nonZero = stat.count > 0 || (stat.metricValue != null && stat.metricValue !== 0);
      const tier = configured && nonZero ? 0 : configured ? 1 : nonZero ? 2 : 3;
      return { stat, index, tier };
    })
    .sort((a, b) => (a.tier !== b.tier ? a.tier - b.tier : a.index - b.index))
    .map((entry) => entry.stat);
}

export function SmartStatButtonsBar({
  companyCode,
  companyId,
  app,
  model,
  recordId,
  variant = "bar",
}: SmartStatButtonsBarProps): ReactElement | null {
  const { t } = useTranslation();

  const statsQuery = useQuery({
    queryKey: ["data", "stats", companyCode, app, model, recordId],
    queryFn: ({ signal }) => fetchRecordStats({ companyId, app, model, id: recordId }, signal),
    enabled: Boolean(recordId),
    staleTime: 15_000,
  });

  const stats = statsQuery.data?.stats ?? [];
  const { visibleStats, overflowStats } = useMemo(() => {
    const prioritized = prioritizeStatButtons(stats);
    return {
      visibleStats: prioritized.slice(0, MAX_VISIBLE_STAT_BUTTONS),
      overflowStats: prioritized.slice(MAX_VISIBLE_STAT_BUTTONS),
    };
  }, [stats]);

  if (visibleStats.length === 0) {
    return null;
  }

  const containerClass =
    variant === "header"
      ? "flex flex-wrap items-center justify-end gap-0 overflow-hidden rounded-lg border border-border bg-card shadow-xs"
      : "flex flex-wrap items-center justify-end gap-2 border-b border-border bg-muted/30 px-4 py-2.5";

  const moreButtonClass =
    variant === "header"
      ? "inline-flex items-center gap-1.5 self-stretch border-s border-border bg-card px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
      : "inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-xs transition-colors hover:border-primary/40 hover:bg-accent hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring";

  return (
    <div
      data-testid="smart-stat-buttons-bar"
      aria-label={t("widgets.statButtons.ariaLabel")}
      className={containerClass}
    >
      {visibleStats.map((stat) => {
        const Icon = (stat.icon ? ICON_MAP[stat.icon.toLowerCase()] : undefined) ?? Link2;
        const accent: StatButtonAccent = stat.accent ?? "primary";
        const hasRichMetric =
          (stat.metric === "sum" || stat.metric === "avg") && stat.metricValue != null;
        const primaryValue = formatStatMetricValue(stat);

        const buttonClass =
          variant === "header"
            ? "group inline-flex items-center gap-2.5 border-s border-border bg-card px-3.5 py-2 text-start transition-colors first:border-s-0 hover:bg-accent/70 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
            : "group inline-flex items-center gap-2.5 rounded-lg border border-border bg-background px-3 py-1.5 text-start shadow-xs transition-colors hover:border-primary/40 hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring";

        return (
          <Link
            key={stat.key}
            to={buildStatButtonHref(companyCode, recordId, stat)}
            data-testid={`stat-button-${stat.model}-${stat.filterField}`}
            className={buttonClass}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${ACCENT_ICON_CLASS[accent]}`}
            >
              <Icon className="h-4 w-4" aria-hidden={true} />
            </span>
            <span className="flex flex-col leading-tight">
              <span
                data-testid={`stat-button-count-${stat.model}-${stat.filterField}`}
                className={`font-mono text-sm font-semibold tabular-nums ${ACCENT_VALUE_CLASS[accent]}`}
              >
                {primaryValue}
              </span>
              <span className="text-xs text-muted-foreground">
                {stat.label}
                {hasRichMetric ? (
                  <span className="ms-1 font-mono tabular-nums text-muted-foreground/80">
                    {t("widgets.statButtons.countParen", { count: stat.count })}
                  </span>
                ) : null}
              </span>
            </span>
            <ChevronRight
              className="ms-1 h-3.5 w-3.5 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
              aria-hidden={true}
            />
          </Link>
        );
      })}

      {overflowStats.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-testid="smart-buttons-more-btn"
              aria-label={t("widgets.statButtons.moreAriaLabel", { count: overflowStats.length })}
              className={moreButtonClass}
            >
              <span>{t("widgets.statButtons.more", { count: overflowStats.length })}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            data-testid="smart-buttons-more-menu"
            className="min-w-[220px]"
          >
            {overflowStats.map((stat) => {
              const Icon = (stat.icon ? ICON_MAP[stat.icon.toLowerCase()] : undefined) ?? Link2;
              const accent: StatButtonAccent = stat.accent ?? "primary";
              const primaryValue = formatStatMetricValue(stat);
              return (
                <DropdownMenuItem key={stat.key} asChild>
                  <Link
                    to={buildStatButtonHref(companyCode, recordId, stat)}
                    data-testid={`stat-button-${stat.model}-${stat.filterField}`}
                    className="flex w-full items-center justify-between gap-3"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded ${ACCENT_ICON_CLASS[accent]}`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden={true} />
                      </span>
                      <span className="truncate text-xs font-medium text-foreground">
                        {stat.label}
                      </span>
                    </span>
                    <span
                      data-testid={`stat-button-count-${stat.model}-${stat.filterField}`}
                      className={`shrink-0 font-mono text-xs font-semibold tabular-nums ${ACCENT_VALUE_CLASS[accent]}`}
                    >
                      {primaryValue}
                    </span>
                  </Link>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
