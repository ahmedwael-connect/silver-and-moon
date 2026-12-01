import type { ScheduledJobDto } from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Play, Plus, Trash2 } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ScheduleEditorDialog } from "@/features/builder/schedules/ScheduleEditorDialog";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { formatAdminTimestamp } from "@/features/settings/format-timestamp";
import { deleteSchedule, listSchedules, runScheduleNow, updateSchedule } from "@/lib/api/jobs";
import { listScripts } from "@/lib/api/scripts";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export function BuilderSchedulesPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();

  const [appIdFilter, setAppIdFilter] = useState("");
  const [enabledFilter, setEnabledFilter] = useState<"" | "true" | "false">("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ScheduledJobDto | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingSchedule, setDeletingSchedule] = useState<ScheduledJobDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const queryParams = useMemo(
    () => ({
      ...(appIdFilter ? { appId: appIdFilter } : {}),
      ...(enabledFilter ? { enabled: enabledFilter === "true" } : {}),
    }),
    [appIdFilter, enabledFilter],
  );

  const schedulesQuery = useQuery({
    queryKey: queryKeys.meta.schedules(queryParams),
    queryFn: ({ signal }) => listSchedules(queryParams, signal),
  });

  const scriptsQuery = useQuery({
    queryKey: queryKeys.meta.scripts({ trigger: "scheduled", limit: 100 }),
    queryFn: ({ signal }) => listScripts({ trigger: "scheduled", limit: 100 }, signal),
  });

  const apps = overviewQuery.data?.apps ?? [];
  const scripts = scriptsQuery.data?.data ?? [];
  const appById = useMemo(() => new Map(apps.map((a) => [a.id, a])), [apps]);

  const invalidateSchedules = (): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.schedulesAll() });
  };

  const handleRunNow = async (sched: ScheduledJobDto): Promise<void> => {
    setRunningId(sched.id);
    try {
      await runScheduleNow(sched.id);
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.jobsAll() });
      toast.success(t("builder.schedules.runNowToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setRunningId(null);
    }
  };

  const handleToggleEnabled = async (sched: ScheduledJobDto): Promise<void> => {
    setTogglingId(sched.id);
    try {
      await updateSchedule(sched.id, {
        baseRevision: sched.revision,
        enabled: !sched.enabled,
      });
      invalidateSchedules();
      toast.success(t("builder.schedules.updatedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deletingSchedule) return;
    setDeleting(true);
    try {
      await deleteSchedule(deletingSchedule.id);
      invalidateSchedules();
      toast.success(t("builder.schedules.deletedToast"));
      setDeletingSchedule(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setDeleting(false);
    }
  };

  const schedules = schedulesQuery.data ?? [];

  return (
    <div className="space-y-6" data-testid="builder-schedules-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("builder.schedules.heading")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("builder.schedules.subtitle")}</p>
        </div>
        <Button
          onClick={() => {
            setEditingSchedule(null);
            setEditorOpen(true);
          }}
          disabled={apps.length === 0}
          data-testid="new-schedule-btn"
        >
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          {t("builder.schedules.newButton")}
        </Button>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-4 pt-6">
          <div className="space-y-1.5">
            <Label htmlFor="schedules-app-filter">{t("builder.schedules.filters.app")}</Label>
            <select
              id="schedules-app-filter"
              value={appIdFilter}
              onChange={(e) => setAppIdFilter(e.target.value)}
              className="flex h-9 w-48 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              <option value="">{t("builder.schedules.filters.allApps")}</option>
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="schedules-enabled-filter">
              {t("builder.schedules.filters.status")}
            </Label>
            <select
              id="schedules-enabled-filter"
              value={enabledFilter}
              onChange={(e) => setEnabledFilter(e.target.value as "" | "true" | "false")}
              className="flex h-9 w-40 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              <option value="">{t("builder.schedules.filters.allStatuses")}</option>
              <option value="true">{t("builder.schedules.status.enabled")}</option>
              <option value="false">{t("builder.schedules.status.disabled")}</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {schedulesQuery.isPending && <PageLoading />}
      {schedulesQuery.isError && (
        <ErrorState error={schedulesQuery.error} onRetry={() => void schedulesQuery.refetch()} />
      )}

      {!schedulesQuery.isPending && !schedulesQuery.isError && schedules.length === 0 && (
        <EmptyState
          title={t("builder.schedules.emptyTitle")}
          description={t("builder.schedules.emptyDescription")}
        />
      )}

      {!schedulesQuery.isPending && !schedulesQuery.isError && schedules.length > 0 && (
        <div className="grid gap-4">
          {schedules.map((sched) => {
            const appLabel = appById.get(sched.appId)?.label ?? sched.appId;
            return (
              <Card key={sched.id} data-testid={`schedule-card-${sched.name}`}>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <CardTitle className="text-base">{sched.label}</CardTitle>
                      <Badge variant={sched.enabled ? "default" : "secondary"}>
                        {sched.enabled
                          ? t("builder.schedules.status.enabled")
                          : t("builder.schedules.status.disabled")}
                      </Badge>
                    </div>
                    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="font-mono">{sched.name}</span>
                      <span>{appLabel}</span>
                      <span className="font-mono">{sched.scriptName ?? sched.scriptId}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleRunNow(sched)}
                      disabled={runningId === sched.id}
                      data-testid={`schedule-run-now-${sched.name}`}
                    >
                      <Play className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                      {t("builder.schedules.runNow")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingSchedule(sched);
                        setEditorOpen(true);
                      }}
                    >
                      <Pencil className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                      {t("common.edit")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleToggleEnabled(sched)}
                      disabled={togglingId === sched.id}
                    >
                      {sched.enabled
                        ? t("builder.schedules.disable")
                        : t("builder.schedules.enable")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDeletingSchedule(sched)}
                      aria-label={t("common.delete")}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-6 text-xs text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-foreground">
                      {t("builder.schedules.fields.cronExpr")}
                    </span>
                    <span className="font-mono">{sched.cronExpr}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-foreground">
                      {t("builder.schedules.nextRunLabel")}
                    </span>
                    <span>
                      {formatAdminTimestamp(sched.nextRunAt, undefined, i18n.language)?.exact ??
                        sched.nextRunAt}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-foreground">
                      {t("builder.schedules.lastRunLabel")}
                    </span>
                    <span>
                      {sched.lastRunAt
                        ? (formatAdminTimestamp(sched.lastRunAt, undefined, i18n.language)?.exact ??
                          sched.lastRunAt)
                        : t("builder.schedules.neverRan")}
                    </span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <ScheduleEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        schedule={editingSchedule}
        apps={apps}
        scripts={scripts}
        {...(appIdFilter ? { defaultAppId: appIdFilter } : {})}
      />

      <Dialog
        open={deletingSchedule !== null}
        onOpenChange={(open) => !open && setDeletingSchedule(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("builder.schedules.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.schedules.deleteDescription", {
                name: deletingSchedule?.label ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingSchedule(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
              disabled={deleting}
            >
              {deleting ? t("common.deleting") : t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
