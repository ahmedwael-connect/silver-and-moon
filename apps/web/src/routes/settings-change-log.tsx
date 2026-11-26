import { STEP_CLASSES, type StepClass } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  CHANGE_LOG_PAGE_SIZES,
  type ChangeLogUrlState,
  parseChangeLogSearchParams,
  serializeChangeLogSearchParams,
} from "@/features/settings/change-log-state";
import { formatAdminTimestamp } from "@/features/settings/format-timestamp";
import { listGlobalChangeLog } from "@/lib/api/admin";
import { fetchMetaOverview } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

const CLASS_BADGE_STYLES: Record<StepClass, string> = {
  metadata_only: "bg-slate-500/15 text-slate-700",
  safe: "bg-emerald-500/15 text-emerald-700",
  needs_confirmation: "bg-amber-500/15 text-amber-800",
  destructive: "bg-rose-500/15 text-rose-700",
  blocked: "bg-red-600/20 text-red-800",
};

export function SettingsChangeLogPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [dismissedInvalidNotice, setDismissedInvalidNotice] = useState(false);

  const urlState = useMemo(() => parseChangeLogSearchParams(searchParams), [searchParams]);

  useEffect(() => {
    if (urlState.hadInvalidParams) {
      setDismissedInvalidNotice(false);
    }
  }, [urlState.hadInvalidParams]);

  const updateState = (patch: Partial<Omit<ChangeLogUrlState, "hadInvalidParams">>): void => {
    const next = {
      appId: patch.appId ?? urlState.appId,
      modelId: patch.modelId ?? urlState.modelId,
      highestClass: patch.highestClass ?? urlState.highestClass,
      page: patch.page ?? urlState.page,
      size: patch.size ?? urlState.size,
    };
    setSearchParams(serializeChangeLogSearchParams(next), { replace: true });
  };

  const overviewQuery = useQuery({
    queryKey: queryKeys.meta.overview(),
    queryFn: ({ signal }) => fetchMetaOverview(signal),
  });

  const offset = (urlState.page - 1) * urlState.size;
  const queryParams = {
    ...(urlState.appId ? { appId: urlState.appId } : {}),
    ...(urlState.modelId ? { modelId: urlState.modelId } : {}),
    ...(urlState.highestClass !== "all" ? { highestClass: urlState.highestClass } : {}),
    limit: urlState.size,
    offset,
    withTotal: true,
  };

  const logQuery = useQuery({
    queryKey: queryKeys.admin.changeLog(queryParams),
    queryFn: ({ signal }) => listGlobalChangeLog(queryParams, signal),
  });

  const apps = overviewQuery.data?.apps ?? [];
  const availableModels = useMemo(() => {
    if (urlState.appId) {
      return apps.find((a) => a.id === urlState.appId)?.models ?? [];
    }
    return apps.flatMap((a) => a.models.map((m) => ({ ...m, appLabel: a.label })));
  }, [apps, urlState.appId]);

  const toggleExpand = (id: string): void => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const hasFilters = Boolean(urlState.appId || urlState.modelId || urlState.highestClass !== "all");
  const rows = logQuery.data?.data ?? [];
  const pageMeta = logQuery.data?.page;
  const total = pageMeta?.total ?? 0;
  const fromIdx = total === 0 ? 0 : offset + 1;
  const toIdx = offset + rows.length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("settings.changeLog.heading")}</h1>
        <p className="text-sm text-muted-foreground">{t("settings.changeLog.subtitle")}</p>
      </div>

      {urlState.hadInvalidParams && !dismissedInvalidNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm"
        >
          <span>{t("settings.changeLog.invalidParamsNotice")}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDismissedInvalidNotice(true)}
          >
            {t("common.close")}
          </Button>
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <label htmlFor="changelog-app-filter" className="text-xs font-medium">
              {t("settings.changeLog.appFilterLabel")}
            </label>
            <select
              id="changelog-app-filter"
              data-testid="changelog-app-filter"
              value={urlState.appId}
              onChange={(e) => updateState({ appId: e.target.value, modelId: "", page: 1 })}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
            >
              <option value="">{t("settings.changeLog.appAll")}</option>
              {apps.map((app) => (
                <option key={app.id} value={app.id}>
                  {app.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="changelog-model-filter" className="text-xs font-medium">
              {t("settings.changeLog.modelFilterLabel")}
            </label>
            <select
              id="changelog-model-filter"
              data-testid="changelog-model-filter"
              value={urlState.modelId}
              onChange={(e) => updateState({ modelId: e.target.value, page: 1 })}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
            >
              <option value="">{t("settings.changeLog.modelAll")}</option>
              {availableModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="changelog-class-filter" className="text-xs font-medium">
              {t("settings.changeLog.classFilterLabel")}
            </label>
            <select
              id="changelog-class-filter"
              data-testid="changelog-class-filter"
              value={urlState.highestClass}
              onChange={(e) =>
                updateState({
                  highestClass: e.target.value as StepClass | "all",
                  page: 1,
                })
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
            >
              <option value="all">{t("settings.changeLog.classAll")}</option>
              {STEP_CLASSES.map((cls) => (
                <option key={cls} value={cls}>
                  {t(`settings.changeLog.classes.${cls}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1">
              <label htmlFor="changelog-size-select" className="text-xs font-medium">
                {t("settings.changeLog.pageSizeLabel")}
              </label>
              <select
                id="changelog-size-select"
                data-testid="changelog-size-select"
                value={urlState.size}
                onChange={(e) => updateState({ size: Number(e.target.value), page: 1 })}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                {CHANGE_LOG_PAGE_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            {hasFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  updateState({ appId: "", modelId: "", highestClass: "all", page: 1 })
                }
                data-testid="changelog-clear-filters"
              >
                {t("settings.changeLog.clearFilters")}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {logQuery.isLoading ? (
        <PageLoading />
      ) : logQuery.error ? (
        <ErrorState
          error={logQuery.error}
          onRetry={() => {
            void logQuery.refetch();
          }}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title={
            hasFilters ? t("settings.changeLog.noResultsTitle") : t("settings.changeLog.emptyTitle")
          }
          description={
            hasFilters
              ? t("settings.changeLog.noResultsDescription")
              : t("settings.changeLog.emptyDescription")
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div
              role="region"
              aria-label={t("settings.changeLog.tableRegionLabel")}
              tabIndex={0}
              className="relative overflow-x-auto"
            >
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.changeLog.columns.when")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.changeLog.columns.target")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.changeLog.columns.revision")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.changeLog.columns.class")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.changeLog.columns.summary")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.changeLog.columns.appliedBy")}
                    </th>
                    <th className="px-4 py-3 text-end font-medium">
                      {t("settings.changeLog.columns.details")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((entry) => {
                    const expanded = expandedIds.has(entry.id);
                    const formatted = formatAdminTimestamp(
                      entry.appliedAt,
                      Date.now(),
                      i18n.language,
                    );
                    return (
                      <Fragment key={entry.id}>
                        <tr
                          data-testid={`changelog-row-${entry.id}`}
                          className="border-b border-border last:border-b-0"
                        >
                          <td className="relative px-4 py-3 whitespace-nowrap text-start">
                            <span>{formatted ? formatted.relative : entry.appliedAt}</span>
                            {formatted && (
                              <span className="sr-only">
                                {t("settings.users.exactTimestamp", { value: formatted.exact })}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-start">
                            <div className="font-medium">
                              {t("settings.changeLog.targetLabel", {
                                app: entry.appLabel,
                                model: entry.modelLabel,
                              })}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {t("settings.changeLog.targetApiName", {
                                app: entry.appApiName,
                                model: entry.modelApiName,
                              })}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-start">
                            {t("settings.changeLog.revisionRange", {
                              from: entry.revisionFrom,
                              to: entry.revisionTo,
                            })}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-start">
                            <span
                              className={cn(
                                "inline-flex rounded px-2 py-0.5 text-xs font-medium",
                                CLASS_BADGE_STYLES[entry.highestClass],
                              )}
                            >
                              {t(`settings.changeLog.classes.${entry.highestClass}`)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-start">{entry.summary}</td>
                          <td className="px-4 py-3 whitespace-nowrap text-start">
                            {entry.appliedByName ??
                              entry.appliedBy ??
                              t("settings.changeLog.systemActor")}
                          </td>
                          <td className="px-4 py-3 text-end">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-expanded={expanded}
                              onClick={() => toggleExpand(entry.id)}
                              data-testid={`changelog-expand-${entry.id}`}
                            >
                              {expanded ? (
                                <ChevronDown className="me-1 h-4 w-4" aria-hidden="true" />
                              ) : (
                                <ChevronRight
                                  className="me-1 h-4 w-4 rtl:rotate-180"
                                  aria-hidden="true"
                                />
                              )}
                              <span>
                                {expanded
                                  ? t("settings.changeLog.collapseSteps")
                                  : t("settings.changeLog.expandSteps")}
                              </span>
                            </Button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="border-b border-border bg-muted/20">
                            <td colSpan={7} className="px-6 py-3 text-start">
                              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                {t("settings.changeLog.stepsHeading")}
                              </p>
                              <ul className="space-y-1.5 text-sm">
                                {entry.steps.map((step, idx) => (
                                  <li key={idx} className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={cn(
                                        "inline-flex rounded px-1.5 py-0.5 text-xs font-medium",
                                        CLASS_BADGE_STYLES[step.class],
                                      )}
                                    >
                                      {t(`settings.changeLog.classes.${step.class}`)}
                                    </span>
                                    <span>{step.description}</span>
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                {t("settings.changeLog.paginationSummary", { from: fromIdx, to: toIdx, total })}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={urlState.page <= 1}
                  onClick={() => updateState({ page: urlState.page - 1 })}
                >
                  {t("common.previous")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!pageMeta?.hasMore}
                  onClick={() => updateState({ page: urlState.page + 1 })}
                >
                  {t("common.next")}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
