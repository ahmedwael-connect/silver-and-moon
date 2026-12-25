import type {
  AutomationDto,
  AutomationRunStatus,
  CreateAutomationInput,
  DryRunAutomationResponse,
  FieldDto,
  UpdateAutomationInput,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Pencil, Play, Plus, Trash2, Zap } from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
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
import {
  createAutomation,
  deleteAutomation,
  dryRunAutomation,
  listAutomationRuns,
  listAutomations,
  updateAutomation,
} from "@/lib/api/automations";
import { queryKeys } from "@/lib/query-keys";
import { AutomationEditorDialog } from "./AutomationEditorDialog";

export interface ModelAutomationsCardProps {
  modelId: string;
  modelLabel: string;
  fields: FieldDto[];
  companyId?: string | null;
}

function getRunStatusVariant(
  status: AutomationRunStatus,
): "default" | "secondary" | "destructive" | "outline" {
  if (status === "succeeded") {
    return "secondary";
  }
  if (status === "failed") {
    return "destructive";
  }
  return "outline";
}

export function ModelAutomationsCard({
  modelId,
  modelLabel,
  fields,
  companyId = null,
}: ModelAutomationsCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<AutomationDto | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [dryRunTarget, setDryRunTarget] = useState<AutomationDto | null>(null);
  const [dryRunRecordId, setDryRunRecordId] = useState("");
  const [dryRunResult, setDryRunResult] = useState<DryRunAutomationResponse | null>(null);
  const [dryRunError, setDryRunError] = useState<string | null>(null);

  const [runsTarget, setRunsTarget] = useState<AutomationDto | null>(null);

  const automationsQuery = useQuery({
    queryKey: queryKeys.meta.automations(modelId),
    queryFn: ({ signal }) => listAutomations(modelId, signal),
    enabled: modelId.length > 0,
  });

  const runsQuery = useQuery({
    queryKey: queryKeys.meta.automationRuns(runsTarget?.id ?? ""),
    queryFn: ({ signal }) => listAutomationRuns(runsTarget?.id ?? "", signal),
    enabled: Boolean(runsTarget),
  });

  const invalidateAutomations = (): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.automations(modelId) });
  };

  const createMutation = useMutation({
    mutationFn: (input: CreateAutomationInput) => createAutomation(input),
    onSuccess: () => {
      toast.success(t("builder.automations.createdToast"));
      setEditorOpen(false);
      setEditing(null);
      setFormError(null);
      invalidateAutomations();
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : t("builder.automations.errors.saveFailed"));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateAutomationInput }) =>
      updateAutomation(id, input),
    onSuccess: () => {
      toast.success(t("builder.automations.updatedToast"));
      setEditorOpen(false);
      setEditing(null);
      setFormError(null);
      invalidateAutomations();
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : t("builder.automations.errors.saveFailed"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAutomation(id),
    onSuccess: () => {
      toast.success(t("builder.automations.deletedToast"));
      invalidateAutomations();
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : t("builder.automations.errors.deleteFailed"),
      );
    },
  });

  const dryRunMutation = useMutation({
    mutationFn: ({ id, recordId }: { id: string; recordId: string }) =>
      dryRunAutomation(id, recordId, companyId),
    onSuccess: (res) => {
      setDryRunError(null);
      setDryRunResult(res);
    },
    onError: (err) => {
      setDryRunResult(null);
      setDryRunError(
        err instanceof Error ? err.message : t("builder.automations.errors.dryRunFailed"),
      );
    },
  });

  const handleDryRunSubmit = (e: FormEvent): void => {
    e.preventDefault();
    if (!dryRunTarget) {
      return;
    }
    const trimmed = dryRunRecordId.trim();
    if (!trimmed) {
      setDryRunError(t("builder.automations.errors.recordIdRequired"));
      return;
    }
    setDryRunError(null);
    dryRunMutation.mutate({ id: dryRunTarget.id, recordId: trimmed });
  };

  const automations = automationsQuery.data ?? [];

  return (
    <Card data-testid="model-automations-card">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Zap className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>{t("builder.automations.title")}</span>
          </CardTitle>
          <CardDescription>
            {t("builder.automations.description", { model: modelLabel })}
          </CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          data-testid="add-automation-btn"
          onClick={() => {
            setEditing(null);
            setFormError(null);
            setEditorOpen(true);
          }}
        >
          <Plus className="me-1 h-4 w-4" aria-hidden="true" />
          <span>{t("builder.automations.addAutomation")}</span>
        </Button>
      </CardHeader>

      <CardContent>
        {automationsQuery.isPending && (
          <p className="text-sm text-muted-foreground">{t("builder.automations.loading")}</p>
        )}

        {automationsQuery.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t("builder.automations.errors.loadFailed")}
          </p>
        )}

        {!automationsQuery.isPending && !automationsQuery.isError && automations.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("builder.automations.empty")}</p>
        )}

        {automations.length > 0 && (
          <ul className="space-y-2" data-testid="automations-list">
            {automations.map((automation) => (
              <li
                key={automation.id}
                data-testid={`automation-row-${automation.name}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/20 px-3 py-2.5"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{automation.label}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {automation.name}
                    </span>
                    <Badge variant="outline">
                      {t(`builder.automations.triggers.${automation.trigger}`)}
                    </Badge>
                    <Badge variant={automation.enabled ? "secondary" : "outline"}>
                      {automation.enabled
                        ? t("builder.automations.statusEnabled")
                        : t("builder.automations.statusDisabled")}
                    </Badge>
                    {automation.packageManaged && (
                      <Badge variant="outline">{t("builder.automations.packageManaged")}</Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("builder.automations.summaryLine", {
                      count: automation.actions.length,
                    })}
                    {automation.targetState
                      ? ` · ${t("builder.automations.targetStateBadge", { state: automation.targetState })}`
                      : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`dry-run-automation-${automation.name}`}
                    onClick={() => {
                      setDryRunTarget(automation);
                      setDryRunRecordId("");
                      setDryRunResult(null);
                      setDryRunError(null);
                    }}
                  >
                    <Play className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.automations.testDryRun")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`runs-automation-${automation.name}`}
                    onClick={() => setRunsTarget(automation)}
                  >
                    <History className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.automations.recentRuns")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-testid={`edit-automation-${automation.name}`}
                    onClick={() => {
                      setEditing(automation);
                      setFormError(null);
                      setEditorOpen(true);
                    }}
                  >
                    <Pencil className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.automations.edit")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    disabled={deleteMutation.isPending}
                    data-testid={`delete-automation-${automation.name}`}
                    onClick={() => deleteMutation.mutate(automation.id)}
                  >
                    <Trash2 className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.automations.delete")}</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <AutomationEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        modelId={modelId}
        fields={fields}
        editing={editing}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
        errorMessage={formError}
        onCreate={(input) => createMutation.mutate(input)}
        onUpdate={(id, input) => updateMutation.mutate({ id, input })}
      />

      <Dialog
        open={Boolean(dryRunTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDryRunTarget(null);
          }
        }}
      >
        <DialogContent data-testid="automation-dry-run-dialog" className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("builder.automations.dryRunTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.automations.dryRunDescription", {
                name: dryRunTarget?.label ?? "",
              })}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleDryRunSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="automation-dry-run-record-id">
                {t("builder.automations.dryRunRecordIdLabel")}
              </Label>
              <Input
                id="automation-dry-run-record-id"
                data-testid="dry-run-record-id-input"
                className="font-mono text-xs"
                placeholder={t("builder.automations.dryRunRecordIdPlaceholder")}
                value={dryRunRecordId}
                onChange={(e) => setDryRunRecordId(e.target.value)}
              />
            </div>

            {dryRunError && (
              <p role="alert" className="text-xs text-destructive">
                {dryRunError}
              </p>
            )}

            {dryRunResult && (
              <div
                data-testid="dry-run-result"
                className="space-y-3 rounded-md border border-border bg-muted/20 p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={dryRunResult.matched ? "secondary" : "outline"}
                    data-testid="dry-run-match-badge"
                  >
                    {dryRunResult.matched
                      ? t("builder.automations.dryRunMatched")
                      : t("builder.automations.dryRunNotMatched")}
                  </Badge>
                  {dryRunResult.reason && (
                    <span className="text-xs text-muted-foreground">{dryRunResult.reason}</span>
                  )}
                </div>

                {dryRunResult.previewSteps.length > 0 ? (
                  <ul className="space-y-1.5" data-testid="dry-run-preview-steps">
                    {dryRunResult.previewSteps.map((step) => (
                      <li
                        key={step.index}
                        className="flex flex-wrap items-center gap-2 rounded border border-border bg-background px-2.5 py-1.5 text-xs"
                      >
                        <Badge variant="outline">
                          {t("builder.automations.stepNumber", { number: step.index + 1 })}
                        </Badge>
                        <span className="font-mono text-muted-foreground">{step.kind}</span>
                        <span>{step.summary}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t("builder.automations.dryRunNoSteps")}
                  </p>
                )}
              </div>
            )}

            <DialogFooter className="gap-2 sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setDryRunTarget(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                data-testid="run-dry-run-btn"
                disabled={dryRunMutation.isPending}
              >
                {dryRunMutation.isPending
                  ? t("builder.automations.dryRunRunning")
                  : t("builder.automations.runDryRun")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(runsTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setRunsTarget(null);
          }
        }}
      >
        <DialogContent
          data-testid="automation-runs-panel"
          className="max-h-[85vh] overflow-y-auto sm:max-w-2xl"
        >
          <DialogHeader>
            <DialogTitle>{t("builder.automations.runsTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.automations.runsDescription", {
                name: runsTarget?.label ?? "",
              })}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {runsQuery.isPending && (
              <p className="text-sm text-muted-foreground">
                {t("builder.automations.runsLoading")}
              </p>
            )}

            {runsQuery.isError && (
              <p role="alert" className="text-sm text-destructive">
                {t("builder.automations.errors.runsLoadFailed")}
              </p>
            )}

            {!runsQuery.isPending && !runsQuery.isError && (runsQuery.data ?? []).length === 0 && (
              <p className="text-sm text-muted-foreground">{t("builder.automations.runsEmpty")}</p>
            )}

            {(runsQuery.data ?? []).length > 0 && (
              <ul className="space-y-2" data-testid="automation-runs-list">
                {(runsQuery.data ?? []).map((run) => (
                  <li
                    key={run.id}
                    data-testid={`automation-run-row-${run.id}`}
                    className="space-y-1.5 rounded-md border border-border bg-muted/20 px-3 py-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={getRunStatusVariant(run.status)}>
                          {t(`builder.automations.runStatuses.${run.status}`)}
                        </Badge>
                        <span className="font-mono text-muted-foreground">{run.recordId}</span>
                        <span>
                          {t("builder.automations.runStepsExecuted", { count: run.stepsExecuted })}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {t("builder.automations.runDurationMs", { ms: run.durationMs })}
                        </span>
                      </div>
                      <time dateTime={run.createdAt} className="text-muted-foreground">
                        {new Date(run.createdAt).toLocaleString()}
                      </time>
                    </div>
                    {run.error && (
                      <p role="alert" className="font-mono text-destructive">
                        {run.error}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRunsTarget(null)}>
              {t("common.close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
