import {
  getNextCronRun,
  type ScheduledJobDto,
  type ScriptDto,
  validateCronExpression,
} from "@erp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { validateScheduleFormInput } from "@/features/settings/jobs-helpers";
import { createSchedule, updateSchedule } from "@/lib/api/jobs";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

function formatScriptOptionLabel(label: string, name: string): string {
  return `${label} (${name})`;
}

export interface ScheduleEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schedule: ScheduledJobDto | null;
  apps: ReadonlyArray<{ id: string; apiName: string; label: string }>;
  scripts: ScriptDto[];
  defaultAppId?: string;
}

export function ScheduleEditorDialog({
  open,
  onOpenChange,
  schedule,
  apps,
  scripts,
  defaultAppId,
}: ScheduleEditorDialogProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const isEdit = schedule !== null;

  const [appId, setAppId] = useState("");
  const [scriptId, setScriptId] = useState("");
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [cronExpr, setCronExpr] = useState("0 * * * *");
  const [maxAttempts, setMaxAttempts] = useState("3");
  const [enabled, setEnabled] = useState(true);
  const [payloadRaw, setPayloadRaw] = useState("{}");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (schedule) {
      setAppId(schedule.appId);
      setScriptId(schedule.scriptId);
      setName(schedule.name);
      setLabel(schedule.label);
      setCronExpr(schedule.cronExpr);
      setMaxAttempts(String(schedule.maxAttempts));
      setEnabled(schedule.enabled);
      setPayloadRaw(JSON.stringify(schedule.payload ?? {}, null, 2));
    } else {
      const initialAppId = defaultAppId || apps[0]?.id || "";
      setAppId(initialAppId);
      const firstScript = scripts.find(
        (s) => s.appId === initialAppId && s.trigger === "scheduled",
      );
      setScriptId(firstScript?.id ?? "");
      setName("");
      setLabel("");
      setCronExpr("0 * * * *");
      setMaxAttempts("3");
      setEnabled(true);
      setPayloadRaw("{}");
    }
    setErrorText(null);
  }, [open, schedule, defaultAppId, apps, scripts]);

  const scheduledScripts = useMemo(
    () => scripts.filter((s) => s.appId === appId && s.trigger === "scheduled"),
    [scripts, appId],
  );

  const cronPreview = useMemo(() => {
    const trimmed = cronExpr.trim();
    if (!trimmed) return null;
    const check = validateCronExpression(trimmed);
    if (!check.ok) return null;
    try {
      return getNextCronRun(trimmed).toISOString();
    } catch {
      return null;
    }
  }, [cronExpr]);

  const handleAppChange = (nextAppId: string): void => {
    setAppId(nextAppId);
    const matching = scripts.filter((s) => s.appId === nextAppId && s.trigger === "scheduled");
    setScriptId(matching[0]?.id ?? "");
  };

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setErrorText(null);

    const parsedAttempts = Number(maxAttempts);
    const validation = validateScheduleFormInput({
      isEdit,
      appId,
      scriptId,
      name,
      label,
      cronExpr,
      maxAttempts: parsedAttempts,
      payloadRaw,
    });

    if (!validation.ok) {
      setErrorText(t(validation.errorKey));
      return;
    }

    setSaving(true);
    try {
      if (schedule) {
        await updateSchedule(schedule.id, {
          baseRevision: schedule.revision,
          scriptId,
          label: label.trim(),
          cronExpr: cronExpr.trim(),
          maxAttempts: parsedAttempts,
          enabled,
          payload: validation.payload,
        });
        toast.success(t("builder.schedules.updatedToast"));
      } else {
        await createSchedule({
          appId,
          scriptId,
          name: name.trim(),
          label: label.trim(),
          cronExpr: cronExpr.trim(),
          maxAttempts: parsedAttempts,
          enabled,
          payload: validation.payload,
        });
        toast.success(t("builder.schedules.createdToast"));
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.schedulesAll() });
      onOpenChange(false);
    } catch (err) {
      setErrorText(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="schedule-editor-dialog">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("builder.schedules.editTitle") : t("builder.schedules.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("builder.schedules.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {!isEdit && (
            <div className="space-y-1.5">
              <Label htmlFor="schedule-app">{t("builder.schedules.fields.app")}</Label>
              <select
                id="schedule-app"
                value={appId}
                onChange={(e) => handleAppChange(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
              >
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="schedule-script">{t("builder.schedules.fields.script")}</Label>
            <select
              id="schedule-script"
              value={scriptId}
              onChange={(e) => setScriptId(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
            >
              <option value="">{t("builder.schedules.selectScriptPlaceholder")}</option>
              {scheduledScripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatScriptOptionLabel(s.label, s.name)}
                </option>
              ))}
            </select>
          </div>

          {!isEdit && (
            <div className="space-y-1.5">
              <Label htmlFor="schedule-name">{t("builder.schedules.fields.name")}</Label>
              <Input
                id="schedule-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="nightly_cleanup"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="schedule-label">{t("builder.schedules.fields.label")}</Label>
            <Input
              id="schedule-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Nightly Cleanup"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="schedule-cron">{t("builder.schedules.fields.cronExpr")}</Label>
            <Input
              id="schedule-cron"
              value={cronExpr}
              onChange={(e) => setCronExpr(e.target.value)}
              placeholder="0 * * * *"
              className="font-mono"
            />
            {cronPreview ? (
              <p className="text-xs text-muted-foreground">
                {t("builder.schedules.nextRunPreview", { time: cronPreview })}
              </p>
            ) : (
              <p className="text-xs text-destructive">
                {t("builder.schedules.errors.invalidCron")}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="schedule-max-attempts">
                {t("builder.schedules.fields.maxAttempts")}
              </Label>
              <Input
                id="schedule-max-attempts"
                type="number"
                min={1}
                max={20}
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(e.target.value)}
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-input"
                />
                <span>{t("builder.schedules.fields.enabled")}</span>
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="schedule-payload">{t("builder.schedules.fields.payload")}</Label>
            <textarea
              id="schedule-payload"
              rows={3}
              value={payloadRaw}
              onChange={(e) => setPayloadRaw(e.target.value)}
              className="flex w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs shadow-xs"
            />
          </div>

          {errorText && (
            <p className="text-sm text-destructive" role="alert">
              {errorText}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
