import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Bookmark, CalendarClock, Clock } from "lucide-react";
import { type ReactElement, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCompany } from "@/features/companies/CompanyContext";
import { CircularAppLauncher } from "@/features/shell/CircularAppLauncher";
import { listMyOpenActivities } from "@/lib/api/me";
import { getTodayUtcDateString, loadPinnedViews, loadRecentRecords } from "@/lib/workbench-prefs";

export function CompanyHomePage(): ReactElement {
  const { t } = useTranslation();
  const { company } = useCompany();

  const activitiesQuery = useQuery({
    queryKey: ["me", "activities", company.id],
    queryFn: ({ signal }) => listMyOpenActivities(company.id, 6, signal),
    staleTime: 30_000,
  });

  const recentRecords = useMemo(() => loadRecentRecords(company.code), [company.code]);
  const pinnedViews = useMemo(() => loadPinnedViews(company.code), [company.code]);
  const todayStr = getTodayUtcDateString();
  const activities = activitiesQuery.data?.data ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="space-y-1 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          {t("company.homeTitle", { company: company.name })}
        </h1>
        <p className="text-sm text-muted-foreground">{t("company.homeDescription")}</p>
      </div>

      <CircularAppLauncher />

      <section
        aria-label={t("workspace.heading")}
        data-testid="my-workspace-strip"
        className="space-y-3 pt-2"
      >
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("workspace.heading")}
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* My Open Activities */}
          <Card data-testid="workspace-activities-card" className="flex flex-col shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <CalendarClock className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>{t("workspace.myActivities")}</span>
                {activities.length > 0 && (
                  <Badge variant="info" className="ms-auto tabular-nums">
                    {activities.length}
                  </Badge>
                )}
              </CardTitle>
              <CardDescription className="text-xs">
                {t("workspace.myActivitiesDesc")}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex-1 pt-0">
              {activitiesQuery.isPending ? (
                <p className="py-3 text-xs text-muted-foreground">{t("common.loading")}</p>
              ) : activities.length === 0 ? (
                <p
                  className="py-3 text-xs text-muted-foreground"
                  data-testid="workspace-activities-empty"
                >
                  {t("workspace.noActivities")}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {activities.map((act) => {
                    const isOverdue = act.dueDate < todayStr;
                    const isToday = act.dueDate === todayStr;
                    return (
                      <li key={act.id} className="py-2">
                        <Link
                          to={`/c/${company.code}/apps/${act.appApiName}/${act.modelApiName}/${act.recordId}`}
                          data-testid={`workspace-activity-${act.id}`}
                          className="group flex items-start justify-between gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground group-hover:text-primary">
                              {act.summary}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {t("workspace.activityMeta", {
                                type: act.activityTypeLabel,
                                model: act.modelLabel,
                              })}
                            </p>
                          </div>
                          <Badge
                            variant={isOverdue ? "destructive" : isToday ? "warning" : "outline"}
                            className="shrink-0 font-mono text-[10px] tabular-nums"
                          >
                            {act.dueDate}
                          </Badge>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Recently Viewed Records */}
          <Card data-testid="workspace-recent-card" className="flex flex-col shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Clock className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>{t("workspace.recentRecords")}</span>
              </CardTitle>
              <CardDescription className="text-xs">
                {t("workspace.recentRecordsDesc")}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex-1 pt-0">
              {recentRecords.length === 0 ? (
                <p
                  className="py-3 text-xs text-muted-foreground"
                  data-testid="workspace-recent-empty"
                >
                  {t("workspace.noRecentRecords")}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {recentRecords.slice(0, 6).map((rec) => (
                    <li
                      key={`${rec.appApiName}:${rec.modelApiName}:${rec.recordId}`}
                      className="py-2"
                    >
                      <Link
                        to={`/c/${company.code}/apps/${rec.appApiName}/${rec.modelApiName}/${rec.recordId}`}
                        data-testid={`workspace-recent-${rec.recordId}`}
                        className="group flex items-center justify-between gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground group-hover:text-primary">
                            {rec.displayName}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {t("workspace.recentMeta", {
                              app: rec.appLabel,
                              model: rec.modelLabel,
                            })}
                          </p>
                        </div>
                        <ArrowUpRight
                          className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 rtl:-scale-x-100"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Pinned Views */}
          <Card data-testid="workspace-pinned-card" className="flex flex-col shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Bookmark className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>{t("workspace.pinnedViews")}</span>
              </CardTitle>
              <CardDescription className="text-xs">
                {t("workspace.pinnedViewsDesc")}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex-1 pt-0">
              {pinnedViews.length === 0 ? (
                <p
                  className="py-3 text-xs text-muted-foreground"
                  data-testid="workspace-pinned-empty"
                >
                  {t("workspace.noPinnedViews")}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {pinnedViews.slice(0, 6).map((view) => (
                    <li key={view.id} className="py-2">
                      <Link
                        to={`/c/${company.code}/apps/${view.appApiName}/${view.modelApiName}${view.search}`}
                        data-testid={`workspace-pinned-${view.id}`}
                        className="group flex items-center justify-between gap-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground group-hover:text-primary">
                            {view.name}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {view.modelLabel}
                          </p>
                        </div>
                        <ArrowUpRight
                          className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 rtl:-scale-x-100"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}
