import {
  type CatalogModel,
  type CatalogWorkflow,
  type CatalogWorkflowTransition,
  type DataRecord,
  extractSelectOptions,
} from "@erp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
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
import { executeUiEffects } from "@/features/actions/effect-runner";
import { getAvailableTransitions, isRecordStateLocked } from "@/features/records/workflow-helpers";
import { executeWorkflowTransition } from "@/lib/api/workflows";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export interface SecondaryWorkflowTracksBarProps {
  workflows: readonly CatalogWorkflow[];
  model: CatalogModel;
  record: DataRecord;
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  isArchived?: boolean;
  onBeforeTransition?: (proceed: () => void) => boolean;
  onTransitionSuccess: (updatedRecord: DataRecord) => void;
  onRefresh?: () => void | Promise<void>;
  onHighlightField?: (field: string, message?: string) => void;
}

interface PendingConfirm {
  workflow: CatalogWorkflow;
  transition: CatalogWorkflowTransition;
  title: string;
  message: string;
}

function showToast(message: string, variant?: "info" | "success" | "warning" | "error"): void {
  switch (variant) {
    case "success":
      toast.success(message);
      break;
    case "warning":
      toast.warning(message);
      break;
    case "error":
      toast.error(message);
      break;
    case "info":
      toast.info(message);
      break;
    default:
      toast(message);
      break;
  }
}

export function SecondaryWorkflowTracksBar({
  workflows,
  model,
  record,
  companyCode,
  companyId,
  appApiName,
  isArchived = false,
  onBeforeTransition,
  onTransitionSuccess,
  onRefresh,
  onHighlightField,
}: SecondaryWorkflowTracksBarProps): ReactElement | null {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [runningKey, setRunningKey] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  if (workflows.length === 0) {
    return null;
  }

  const runTransition = async (
    workflow: CatalogWorkflow,
    transition: CatalogWorkflowTransition,
    confirmed?: boolean,
  ): Promise<void> => {
    const key = `${workflow.fieldApiName}:${transition.name}`;
    setRunningKey(key);
    try {
      const res = await executeWorkflowTransition({
        companyId,
        app: appApiName,
        model: model.apiName,
        id: record.id,
        transitionName: transition.name,
        ...(workflow.id ? { workflowId: workflow.id } : {}),
        fieldApiName: workflow.fieldApiName,
        ...(confirmed !== undefined ? { confirmed } : {}),
        ifMatch: `"${record.updatedAt}"`,
      });

      const hasConfirmEffect = res.uiEffects.some((e) => e.type === "confirm");
      await executeUiEffects(res.uiEffects, {
        navigate: (path) => {
          navigate(path);
        },
        toast: showToast,
        ...(onRefresh ? { onRefresh } : {}),
        ...(onHighlightField ? { onHighlightField } : {}),
        onConfirm: (title, message) => {
          setPendingConfirm({ workflow, transition, title, message });
        },
      });

      if (!hasConfirmEffect) {
        onTransitionSuccess(res.record);
        queryClient.setQueryData(
          queryKeys.data.detail(companyCode, appApiName, model.apiName, res.record.id),
          { data: res.record },
        );
        void queryClient.invalidateQueries({
          queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
        });
        void queryClient.invalidateQueries({
          queryKey: ["data", companyCode, appApiName, model.apiName, "history", res.record.id],
        });
        if (res.uiEffects.every((e) => e.type !== "toast")) {
          toast.success(t("workflows.transitionSuccess", { label: transition.label }));
        }
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setRunningKey(null);
    }
  };

  return (
    <div
      data-testid="secondary-workflow-tracks-bar"
      className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 px-4 py-2.5"
    >
      {workflows.map((wf) => {
        const field = model.fields.find((f) => f.apiName === wf.fieldApiName);
        const options = field ? extractSelectOptions(field.config) : [];
        const currentState = String(record[wf.fieldApiName] ?? "");
        const isLocked = isRecordStateLocked(wf, record);
        const availableTransitions = isArchived ? [] : getAvailableTransitions(wf, record);
        const trackTitle = wf.label?.trim() || field?.label || wf.fieldApiName;

        return (
          <div
            key={wf.id ?? wf.fieldApiName}
            data-testid={`secondary-workflow-track-${wf.fieldApiName}`}
            className="flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-[90px] text-xs font-medium text-muted-foreground">
                {trackTitle}
              </span>
              <div className="flex flex-wrap items-center gap-1" aria-label={trackTitle}>
                {options.map((opt) => {
                  const isCurrent = opt.value === currentState;
                  const isOptLocked = wf.lockedStates.includes(opt.value);
                  return (
                    <Badge
                      key={opt.value}
                      variant={isCurrent ? "default" : "outline"}
                      data-testid={`secondary-workflow-pill-${wf.fieldApiName}-${opt.value}`}
                      aria-current={isCurrent ? "step" : undefined}
                      className="gap-1 px-2 py-0.5 text-xs"
                    >
                      {isOptLocked && isCurrent && (
                        <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                      )}
                      <span>{opt.label}</span>
                    </Badge>
                  );
                })}
              </div>
              {isLocked && (
                <span
                  data-testid={`secondary-workflow-locked-${wf.fieldApiName}`}
                  className="ms-1 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground"
                >
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  <span>{t("workflows.lockedBadge")}</span>
                </span>
              )}
            </div>

            {availableTransitions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {availableTransitions.map((tr) => (
                  <Button
                    key={tr.name}
                    type="button"
                    size="sm"
                    variant={tr.variant}
                    disabled={runningKey !== null}
                    data-testid={`secondary-workflow-transition-${wf.fieldApiName}-${tr.name}`}
                    className="h-7 px-2.5 text-xs"
                    onClick={() => {
                      const start = (): void => {
                        void runTransition(wf, tr);
                      };
                      if (onBeforeTransition && !onBeforeTransition(start)) {
                        return;
                      }
                      start();
                    }}
                  >
                    {tr.label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <Dialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
      >
        <DialogContent data-testid="secondary-workflow-confirm-dialog">
          <DialogHeader>
            <DialogTitle>{pendingConfirm?.title ?? ""}</DialogTitle>
            <DialogDescription>{pendingConfirm?.message ?? ""}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setPendingConfirm(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant={pendingConfirm?.transition.variant ?? "default"}
              data-testid="secondary-workflow-confirm-submit-btn"
              onClick={() => {
                const target = pendingConfirm;
                setPendingConfirm(null);
                if (target) {
                  void runTransition(target.workflow, target.transition, true);
                }
              }}
            >
              {t("common.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
