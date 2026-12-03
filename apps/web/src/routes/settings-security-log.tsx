import { AUTH_EVENT_TYPES, type AuthEventType } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatAdminTimestamp } from "@/features/settings/format-timestamp";
import {
  parseSecurityLogSearchParams,
  SECURITY_LOG_PAGE_SIZES,
  type SecurityLogUrlState,
  serializeSecurityLogSearchParams,
} from "@/features/settings/security-log-state";
import { listAuthEvents } from "@/lib/api/admin";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

function eventBadgeClass(event: AuthEventType): string {
  if (
    event === "login_failed" ||
    event === "login_locked" ||
    event === "session_revoked" ||
    event === "sessions_revoked" ||
    event === "api_key_revoked"
  ) {
    return "bg-rose-500/15 text-rose-700 dark:text-rose-300";
  }
  if (
    event === "password_changed" ||
    event === "password_reset" ||
    event === "permissions_updated"
  ) {
    return "bg-amber-500/15 text-amber-800 dark:text-amber-300";
  }
  if (event === "login_ok") {
    return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
  }
  return "bg-slate-500/15 text-slate-700 dark:text-slate-300";
}

function formatEventDetail(detail: Record<string, unknown>, fallback: string): string {
  const entries = Object.entries(detail).filter(
    ([, v]) => v !== null && v !== undefined && v !== "",
  );
  if (entries.length === 0) return fallback;
  return entries.map(([k, v]) => `${k}: ${String(v)}`).join(", ");
}

export function SettingsSecurityLogPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [dismissedInvalidNotice, setDismissedInvalidNotice] = useState(false);

  const urlState = useMemo(() => parseSecurityLogSearchParams(searchParams), [searchParams]);
  const [emailInput, setEmailInput] = useState(urlState.email);

  useEffect(() => {
    setEmailInput(urlState.email);
  }, [urlState.email]);

  useEffect(() => {
    if (urlState.hadInvalidParams) {
      setDismissedInvalidNotice(false);
    }
  }, [urlState.hadInvalidParams]);

  const updateState = (patch: Partial<Omit<SecurityLogUrlState, "hadInvalidParams">>): void => {
    const next = {
      event: patch.event ?? urlState.event,
      email: patch.email ?? urlState.email,
      from: patch.from ?? urlState.from,
      to: patch.to ?? urlState.to,
      page: patch.page ?? urlState.page,
      size: patch.size ?? urlState.size,
    };
    setSearchParams(serializeSecurityLogSearchParams(next), { replace: true });
  };

  useEffect(() => {
    const trimmed = emailInput.trim();
    if (trimmed === urlState.email) return;
    const timer = setTimeout(() => {
      const next = {
        event: urlState.event,
        email: trimmed,
        from: urlState.from,
        to: urlState.to,
        page: 1,
        size: urlState.size,
      };
      setSearchParams(serializeSecurityLogSearchParams(next), { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [
    emailInput,
    urlState.email,
    urlState.event,
    urlState.from,
    urlState.to,
    urlState.size,
    setSearchParams,
  ]);

  const offset = (urlState.page - 1) * urlState.size;
  const queryParams = {
    ...(urlState.event !== "all" ? { event: urlState.event } : {}),
    ...(urlState.email ? { email: urlState.email } : {}),
    ...(urlState.from ? { from: urlState.from } : {}),
    ...(urlState.to ? { to: urlState.to } : {}),
    limit: urlState.size,
    offset,
    withTotal: true,
  };

  const eventsQuery = useQuery({
    queryKey: queryKeys.admin.authEvents(queryParams),
    queryFn: ({ signal }) => listAuthEvents(queryParams, signal),
  });

  const hasFilters = Boolean(
    urlState.event !== "all" || urlState.email || urlState.from || urlState.to,
  );
  const rows = eventsQuery.data?.data ?? [];
  const pageMeta = eventsQuery.data?.page;
  const total = pageMeta?.total ?? 0;
  const fromIdx = total === 0 ? 0 : offset + 1;
  const toIdx = offset + rows.length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("settings.securityLog.heading")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("settings.securityLog.subtitle")}</p>
      </div>

      {urlState.hadInvalidParams && !dismissedInvalidNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm"
        >
          <span>{t("settings.securityLog.invalidParamsNotice")}</span>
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
        <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-1">
            <label htmlFor="seclog-event-filter" className="text-xs font-medium">
              {t("settings.securityLog.eventFilterLabel")}
            </label>
            <select
              id="seclog-event-filter"
              data-testid="seclog-event-filter"
              value={urlState.event}
              onChange={(e) =>
                updateState({ event: e.target.value as AuthEventType | "all", page: 1 })
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
            >
              <option value="all">{t("settings.securityLog.eventAll")}</option>
              {AUTH_EVENT_TYPES.map((ev) => (
                <option key={ev} value={ev}>
                  {t(`settings.securityLog.events.${ev}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="seclog-email-filter" className="text-xs font-medium">
              {t("settings.securityLog.emailLabel")}
            </label>
            <Input
              id="seclog-email-filter"
              data-testid="seclog-email-filter"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder={t("settings.securityLog.emailPlaceholder")}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="seclog-from-filter" className="text-xs font-medium">
              {t("settings.securityLog.fromLabel")}
            </label>
            <Input
              id="seclog-from-filter"
              data-testid="seclog-from-filter"
              type="date"
              value={urlState.from}
              onChange={(e) => updateState({ from: e.target.value, page: 1 })}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="seclog-to-filter" className="text-xs font-medium">
              {t("settings.securityLog.toLabel")}
            </label>
            <Input
              id="seclog-to-filter"
              data-testid="seclog-to-filter"
              type="date"
              value={urlState.to}
              onChange={(e) => updateState({ to: e.target.value, page: 1 })}
            />
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1">
              <label htmlFor="seclog-size-select" className="text-xs font-medium">
                {t("settings.securityLog.pageSizeLabel")}
              </label>
              <select
                id="seclog-size-select"
                data-testid="seclog-size-select"
                value={urlState.size}
                onChange={(e) => updateState({ size: Number(e.target.value), page: 1 })}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                {SECURITY_LOG_PAGE_SIZES.map((s) => (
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
                onClick={() => {
                  setEmailInput("");
                  updateState({ event: "all", email: "", from: "", to: "", page: 1 });
                }}
                data-testid="seclog-clear-filters"
              >
                {t("settings.securityLog.clearFilters")}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {eventsQuery.isLoading ? (
        <PageLoading />
      ) : eventsQuery.error ? (
        <ErrorState
          error={eventsQuery.error}
          onRetry={() => {
            void eventsQuery.refetch();
          }}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title={
            hasFilters
              ? t("settings.securityLog.noResultsTitle")
              : t("settings.securityLog.emptyTitle")
          }
          description={
            hasFilters
              ? t("settings.securityLog.noResultsDescription")
              : t("settings.securityLog.emptyDescription")
          }
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <div
              role="region"
              aria-label={t("settings.securityLog.tableRegionLabel")}
              tabIndex={0}
              className="relative overflow-x-auto"
            >
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.securityLog.columns.when")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.securityLog.columns.event")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.securityLog.columns.email")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.securityLog.columns.ip")}
                    </th>
                    <th className="px-4 py-3 text-start font-medium">
                      {t("settings.securityLog.columns.detail")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((ev) => {
                    const formatted = formatAdminTimestamp(ev.createdAt, Date.now(), i18n.language);
                    return (
                      <tr
                        key={ev.id}
                        data-testid={`seclog-row-${ev.id}`}
                        className="border-b border-border last:border-b-0"
                      >
                        <td className="relative px-4 py-3 whitespace-nowrap text-start">
                          <span>{formatted ? formatted.relative : ev.createdAt}</span>
                          {formatted && (
                            <span className="sr-only">
                              {t("settings.users.exactTimestamp", { value: formatted.exact })}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-start">
                          <span
                            className={cn(
                              "inline-flex rounded px-2 py-0.5 text-xs font-medium",
                              eventBadgeClass(ev.event),
                            )}
                          >
                            {t(`settings.securityLog.events.${ev.event}`)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-start">
                          {ev.email ?? t("settings.securityLog.noEmail")}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-start">
                          {ev.ip ?? t("settings.securityLog.noIp")}
                        </td>
                        <td className="px-4 py-3 text-start text-muted-foreground">
                          {formatEventDetail(ev.detail, t("settings.securityLog.noDetail"))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
              <span className="text-muted-foreground">
                {t("settings.securityLog.paginationSummary", { from: fromIdx, to: toIdx, total })}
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
