import { JOB_KINDS, JOB_STATUSES, type JobDto, type JobKind, type JobStatus } from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, RefreshCw, RotateCcw, XCircle } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { formatAdminTimestamp } from "@/features/settings/format-timestamp";
import { JobDetailDialog } from "@/features/settings/JobDetailDialog";
import {
  canCancelJob,
  canRetryJob,
  formatJobAttempts,
  JOB_STATUS_BADGE_VARIANT,
} from "@/features/settings/jobs-helpers";
import { cancelJob, listJobs, retryJob } from "@/lib/api/jobs";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export function SettingsJobsPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<"" | JobStatus>("");
  const [kindFilter, setKindFilter] = useState<"" | JobKind>("");
  const [selectedJob, setSelectedJob] = useState<JobDto | null>(null);
  const [mutating, setMutating] = useState(false);

  const queryParams = useMemo(
    () => ({
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(kindFilter ? { kind: kindFilter } : {}),
      limit: 50,
      offset: 0,
      withTotal: true,
    }),
    [statusFilter, kindFilter],
  );

  const jobsQuery = useQuery({
    queryKey: queryKeys.admin.jobs(queryParams),
    queryFn: ({ signal }) => listJobs(queryParams, signal),
  });

  const handleRetry = async (jobId: string): Promise<void> => {
    setMutating(true);
    try {
      const updated = await retryJob(jobId);
      setSelectedJob((prev) => (prev?.id === jobId ? updated : prev));
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.jobsAll() });
      toast.success(t("settings.jobs.retriedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setMutating(false);
    }
  };

  const handleCancel = async (jobId: string): Promise<void> => {
    setMutating(true);
    try {
      const updated = await cancelJob(jobId);
      setSelectedJob((prev) => (prev?.id === jobId ? updated : prev));
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.jobsAll() });
      toast.success(t("settings.jobs.cancelledToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setMutating(false);
    }
  };

  const jobs = jobsQuery.data?.data ?? [];

  return (
    <div className="space-y-6" data-testid="settings-jobs-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("settings.jobs.heading")}</h1>
          <p className="text-sm text-muted-foreground">{t("settings.jobs.subtitle")}</p>
        </div>
        <Button
          variant="outline"
          onClick={() => void jobsQuery.refetch()}
          disabled={jobsQuery.isFetching}
          data-testid="refresh-jobs-btn"
        >
          <RefreshCw className="me-1.5 h-4 w-4" aria-hidden="true" />
          {t("settings.jobs.refresh")}
        </Button>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-4 pt-6">
          <div className="space-y-1.5">
            <Label htmlFor="jobs-status-filter">{t("settings.jobs.filters.status")}</Label>
            <select
              id="jobs-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "" | JobStatus)}
              className="flex h-9 w-44 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              <option value="">{t("settings.jobs.filters.allStatuses")}</option>
              {JOB_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`settings.jobs.statuses.${s}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="jobs-kind-filter">{t("settings.jobs.filters.kind")}</Label>
            <select
              id="jobs-kind-filter"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as "" | JobKind)}
              className="flex h-9 w-48 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              <option value="">{t("settings.jobs.filters.allKinds")}</option>
              {JOB_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`settings.jobs.kinds.${k}`)}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {jobsQuery.isPending && <PageLoading />}
      {jobsQuery.isError && (
        <ErrorState error={jobsQuery.error} onRetry={() => void jobsQuery.refetch()} />
      )}

      {!jobsQuery.isPending && !jobsQuery.isError && jobs.length === 0 && (
        <EmptyState
          title={t("settings.jobs.emptyTitle")}
          description={t("settings.jobs.emptyDescription")}
        />
      )}

      {!jobsQuery.isPending && !jobsQuery.isError && jobs.length > 0 && (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-start text-sm">
            <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3 text-start">{t("settings.jobs.columns.script")}</th>
                <th className="px-4 py-3 text-start">{t("settings.jobs.columns.kind")}</th>
                <th className="px-4 py-3 text-start">{t("settings.jobs.columns.status")}</th>
                <th className="px-4 py-3 text-start">{t("settings.jobs.columns.attempts")}</th>
                <th className="px-4 py-3 text-start">{t("settings.jobs.columns.runAt")}</th>
                <th className="px-4 py-3 text-start">{t("settings.jobs.columns.completedAt")}</th>
                <th className="px-4 py-3 text-end">{t("settings.jobs.columns.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {jobs.map((job) => (
                <tr key={job.id} data-testid={`job-row-${job.id}`}>
                  <td className="px-4 py-3 font-mono text-xs">
                    {job.scriptName ?? job.scriptId ?? job.id.slice(0, 8)}
                  </td>
                  <td className="px-4 py-3">{t(`settings.jobs.kinds.${job.kind}`)}</td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={JOB_STATUS_BADGE_VARIANT[job.status]}
                      className={
                        job.status === "failed"
                          ? "border-destructive/40 bg-destructive/10 text-destructive"
                          : undefined
                      }
                    >
                      {t(`settings.jobs.statuses.${job.status}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">{formatJobAttempts(job.attempts, job.maxAttempts)}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {formatAdminTimestamp(job.runAt, undefined, i18n.language)?.exact ?? job.runAt}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {job.completedAt
                      ? (formatAdminTimestamp(job.completedAt, undefined, i18n.language)?.exact ??
                        job.completedAt)
                      : "-"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedJob(job)}
                        aria-label={t("settings.jobs.actions.inspect")}
                        data-testid={`job-inspect-${job.id}`}
                      >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      {canRetryJob(job.status) && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={mutating}
                          onClick={() => void handleRetry(job.id)}
                          data-testid={`job-retry-${job.id}`}
                        >
                          <RotateCcw className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                          {t("settings.jobs.actions.retry")}
                        </Button>
                      )}
                      {canCancelJob(job.status) && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={mutating}
                          onClick={() => void handleCancel(job.id)}
                          data-testid={`job-cancel-${job.id}`}
                        >
                          <XCircle className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                          {t("settings.jobs.actions.cancel")}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <JobDetailDialog
        job={selectedJob}
        open={selectedJob !== null}
        onOpenChange={(open) => !open && setSelectedJob(null)}
        onRetry={(id) => void handleRetry(id)}
        onCancel={(id) => void handleCancel(id)}
        mutating={mutating}
      />
    </div>
  );
}
