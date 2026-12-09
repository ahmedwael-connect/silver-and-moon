import { ACTIVITY_TYPE_COLORS, type ActivityTypeDto, API_NAME_PATTERN } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Plus, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { slugifyApiName } from "@/features/builder/slugify";
import { formatOptionLabel } from "./automation-helpers";
import {
  createModelActivityType,
  deleteModelActivityType,
  fetchModelActivityTypes,
  updateModelActivityType,
} from "@/lib/api/chatter";
import { listScripts } from "@/lib/api/scripts";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export interface ModelActivityTypesCardProps {
  appId: string;
  modelId: string;
}

export function ModelActivityTypesCard({
  appId,
  modelId,
}: ModelActivityTypesCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const typesQuery = useQuery({
    queryKey: queryKeys.meta.activityTypes(modelId),
    queryFn: ({ signal }) => fetchModelActivityTypes(modelId, signal),
  });

  const scriptsQuery = useQuery({
    queryKey: queryKeys.meta.scripts({ appId, trigger: "action" }),
    queryFn: ({ signal }) =>
      listScripts({ appId, trigger: "action", limit: 100, offset: 0 }, signal),
  });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [color, setColor] = useState<string>("slate");
  const [defaultDueDays, setDefaultDueDays] = useState("1");
  const [scriptId, setScriptId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const invalidate = (): Promise<void> =>
    queryClient.invalidateQueries({ queryKey: queryKeys.meta.activityTypes(modelId) });

  const createMutation = useMutation({
    mutationFn: () =>
      createModelActivityType(modelId, {
        name: name.trim(),
        label: label.trim(),
        color,
        defaultDueDays: Math.max(0, Number.parseInt(defaultDueDays, 10) || 1),
        scriptId: scriptId || null,
      }),
    onSuccess: async () => {
      await invalidate();
      setDialogOpen(false);
      setLabel("");
      setName("");
      setNameTouched(false);
      setScriptId("");
      setFormError(null);
      toast.success(t("builder.activityTypes.createdToast"));
    },
    onError: (err) => setFormError(getErrorMessage(t, err)),
  });

  const toggleMutation = useMutation({
    mutationFn: (item: ActivityTypeDto) =>
      updateModelActivityType(modelId, item.id, { enabled: !item.enabled }),
    onSuccess: async () => {
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(t, err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (typeId: string) => deleteModelActivityType(modelId, typeId),
    onSuccess: async () => {
      await invalidate();
      toast.success(t("builder.activityTypes.deletedToast"));
    },
    onError: (err) => toast.error(getErrorMessage(t, err)),
  });

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setFormError(null);
    if (!label.trim()) {
      setFormError(t("builder.activityTypes.labelRequired"));
      return;
    }
    if (!API_NAME_PATTERN.test(name.trim())) {
      setFormError(t("builder.activityTypes.nameInvalid"));
      return;
    }
    createMutation.mutate();
  };

  const types = typesQuery.data ?? [];
  const scripts = scriptsQuery.data?.data ?? [];

  return (
    <Card data-testid="model-activity-types-card">
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>{t("builder.activityTypes.title")}</span>
          </CardTitle>
          <CardDescription>{t("builder.activityTypes.description")}</CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="add-activity-type-btn"
          onClick={() => {
            setFormError(null);
            setDialogOpen(true);
          }}
        >
          <Plus className="me-1 h-4 w-4" aria-hidden="true" />
          <span>{t("builder.activityTypes.addButton")}</span>
        </Button>
      </CardHeader>
      <CardContent>
        {types.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.activityTypes.empty")}</p>
        ) : (
          <div className="divide-y rounded-md border">
            {types.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                data-testid={`activity-type-row-${item.name}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{item.label}</span>
                    <span className="font-mono text-xs text-muted-foreground">{item.name}</span>
                    {item.scriptId && (
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">
                        {t("builder.activityTypes.scriptWiredBadge")}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("builder.activityTypes.dueDaysSummary", { days: item.defaultDueDays })}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      disabled={Boolean(item.packageManaged) || toggleMutation.isPending}
                      onChange={() => toggleMutation.mutate(item)}
                      className="h-4 w-4 rounded border-input accent-primary"
                    />
                    <span>{t("builder.activityTypes.enabledLabel")}</span>
                  </label>
                  {!item.isDefault && !item.packageManaged && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={t("common.delete")}
                      onClick={() => deleteMutation.mutate(item.id)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent data-testid="activity-type-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.activityTypes.dialogTitle")}</DialogTitle>
            <DialogDescription>{t("builder.activityTypes.dialogDesc")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {formError}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="at-label">{t("builder.activityTypes.fields.label")}</Label>
                <Input
                  id="at-label"
                  data-testid="activity-type-label-input"
                  value={label}
                  onChange={(e) => {
                    const next = e.target.value;
                    setLabel(next);
                    if (!nameTouched) {
                      setName(slugifyApiName(next, "field"));
                    }
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="at-name">{t("builder.activityTypes.fields.name")}</Label>
                <Input
                  id="at-name"
                  dir="ltr"
                  className="font-mono"
                  data-testid="activity-type-name-input"
                  value={name}
                  onChange={(e) => {
                    setNameTouched(true);
                    setName(e.target.value);
                  }}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="at-due">{t("builder.activityTypes.fields.defaultDueDays")}</Label>
                <Input
                  id="at-due"
                  type="number"
                  min={0}
                  max={3650}
                  value={defaultDueDays}
                  onChange={(e) => setDefaultDueDays(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="at-color">{t("builder.activityTypes.fields.color")}</Label>
                <select
                  id="at-color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  {ACTIVITY_TYPE_COLORS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="at-script">{t("builder.activityTypes.fields.script")}</Label>
              <select
                id="at-script"
                data-testid="activity-type-script-select"
                value={scriptId}
                onChange={(e) => setScriptId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                <option value="">{t("builder.activityTypes.noScript")}</option>
                {scripts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatOptionLabel(s.label, s.name)}
                  </option>
                ))}
              </select>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                data-testid="activity-type-submit-btn"
                disabled={createMutation.isPending}
              >
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
