import type { JobDto } from "@erp/shared";
import { type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatAdminTimestamp } from "@/features/settings/format-timestamp";
import {
  canCancelJob,
  canRetryJob,
  formatJobAttempts,
  formatJobDuration,
  JOB_STATUS_BADGE_VARIANT,
} from "@/features/settings/jobs-helpers";

export interface JobDetailDialogProps {
  job: JobDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRetry: (jobId: string) => void;
  onCancel: (jobId: string) => void;
  mutating: boolean;
}

export function JobDetailDialog({
  job,
  open,
  onOpenChange,
  onRetry,
  onCancel,
  mutating,
}: JobDetailDialogProps): ReactElement {
  const { t, i18n } = useTranslation();

  if (!job) {
    return <Dialog open={false} onOpenChange={onOpenChange} />;
  }

  const duration = formatJobDuration(job.createdAt, job.completedAt);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" data-testid="job-detail-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span>{t("settings.jobs.detailTitle")}</span>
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
          </DialogTitle>
          <DialogDescription className="font-mono text-xs">{job.id}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">{t("settings.jobs.columns.kind")}</span>
            <span className="font-medium">{t(`settings.jobs.kinds.${job.kind}`)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">{t("settings.jobs.columns.script")}</span>
            <span className="font-mono">{job.scriptName ?? job.scriptId ?? "-"}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">{t("settings.jobs.columns.attempts")}</span>
            <span>{formatJobAttempts(job.attempts, job.maxAttempts)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">{t("settings.jobs.detailDuration")}</span>
            <span>{duration ?? "-"}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">{t("settings.jobs.columns.runAt")}</span>
            <span>
              {formatAdminTimestamp(job.runAt, undefined, i18n.language)?.exact ?? job.runAt}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-foreground">{t("settings.jobs.columns.completedAt")}</span>
            <span>
              {job.completedAt
                ? (formatAdminTimestamp(job.completedAt, undefined, i18n.language)?.exact ??
                  job.completedAt)
                : "-"}
            </span>
          </div>
        </div>

        {job.lastError && (
          <div className="space-y-1">
            <p className="text-xs font-medium text-destructive">{t("settings.jobs.detailError")}</p>
            <pre className="max-h-32 overflow-auto rounded-md border border-destructive/30 bg-destructive/5 p-2 font-mono text-xs text-destructive">
              {job.lastError}
            </pre>
          </div>
        )}

        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            {t("settings.jobs.detailPayload")}
          </p>
          <pre className="max-h-36 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs">
            {JSON.stringify(job.payload, null, 2)}
          </pre>
        </div>

        {job.result !== null && job.result !== undefined && (
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              {t("settings.jobs.detailResult")}
            </p>
            <pre className="max-h-36 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs">
              {JSON.stringify(job.result, null, 2)}
            </pre>
          </div>
        )}

        <DialogFooter>
          {canRetryJob(job.status) && (
            <Button variant="outline" disabled={mutating} onClick={() => onRetry(job.id)}>
              {t("settings.jobs.actions.retry")}
            </Button>
          )}
          {canCancelJob(job.status) && (
            <Button variant="destructive" disabled={mutating} onClick={() => onCancel(job.id)}>
              {t("settings.jobs.actions.cancel")}
            </Button>
          )}
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
