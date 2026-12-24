import type { RecordStatItem } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, ChevronRight, FileText, Layers, Link2, Package, Users } from "lucide-react";
import type { ComponentType, ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { fetchRecordStats } from "@/lib/api/data";

const ICON_MAP: Record<string, ComponentType<{ className?: string; "aria-hidden"?: boolean }>> = {
  users: Users,
  file: FileText,
  package: Package,
  layers: Layers,
  chart: BarChart3,
  link: Link2,
};

export interface SmartStatButtonsBarProps {
  companyCode: string;
  companyId: string | null;
  app: string;
  model: string;
  recordId: string;
}

function buildDrillDownUrl(companyCode: string, recordId: string, stat: RecordStatItem): string {
  const filterJson = JSON.stringify({
    match: "all",
    conditions: [{ field: stat.filterField, op: "eq", value: recordId }],
  });
  const base = `/c/${encodeURIComponent(companyCode)}/apps/${encodeURIComponent(stat.app)}/${encodeURIComponent(stat.model)}`;
  return `${base}?f=${encodeURIComponent(filterJson)}`;
}

export function SmartStatButtonsBar({
  companyCode,
  companyId,
  app,
  model,
  recordId,
}: SmartStatButtonsBarProps): ReactElement | null {
  const { t } = useTranslation();

  const statsQuery = useQuery({
    queryKey: ["data", "stats", companyCode, app, model, recordId],
    queryFn: ({ signal }) => fetchRecordStats({ companyId, app, model, id: recordId }, signal),
    enabled: Boolean(recordId),
    staleTime: 15_000,
  });

  const stats = statsQuery.data?.stats ?? [];
  if (stats.length === 0) {
    return null;
  }

  return (
    <div
      data-testid="smart-stat-buttons-bar"
      aria-label={t("widgets.statButtons.ariaLabel")}
      className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/30 px-4 py-2.5"
    >
      {stats.map((stat) => {
        const Icon = (stat.icon ? ICON_MAP[stat.icon.toLowerCase()] : undefined) ?? Link2;
        return (
          <Link
            key={stat.key}
            to={buildDrillDownUrl(companyCode, recordId, stat)}
            data-testid={`stat-button-${stat.model}-${stat.filterField}`}
            className="group inline-flex items-center gap-2.5 rounded-lg border border-border bg-background px-3 py-1.5 text-start shadow-xs transition-colors hover:border-primary/40 hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Icon className="h-4 w-4" aria-hidden={true} />
            </span>
            <span className="flex flex-col leading-tight">
              <span
                data-testid={`stat-button-count-${stat.model}-${stat.filterField}`}
                className="font-mono text-sm font-semibold tabular-nums text-foreground"
              >
                {stat.count}
              </span>
              <span className="text-xs text-muted-foreground">{stat.label}</span>
            </span>
            <ChevronRight
              className="ms-1 h-3.5 w-3.5 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
              aria-hidden={true}
            />
          </Link>
        );
      })}
    </div>
  );
}
