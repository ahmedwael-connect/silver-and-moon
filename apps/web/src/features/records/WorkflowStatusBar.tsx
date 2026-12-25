import {
  type CatalogModel,
  type CatalogWorkflow,
  type CatalogWorkflowTransition,
  type DataRecord,
  extractSelectOptions,
} from "@erp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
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

export interface WorkflowStatusBarProps {
  workflow: CatalogWorkflow;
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

export function WorkflowStatusBar({
  workflow,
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
}: WorkflowStatusBarProps): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [runningTransition, setRunningTransition] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const stateOptions = useMemo(() => {
    const field = model.fields.find((f) => f.apiName === workflow.fieldApiName);
    if (!field) return [];
    return extractSelectOptions(field.config);
  }, [model.fields, workflow.fieldApiName]);

  const currentState = String(record[workflow.fieldApiName] ?? "");
  const isLocked = isRecordStateLocked(workflow, record);

  const availableTransitions = useMemo(() => {
    if (isArchived) return [];
    return getAvailableTransitions(workflow, record);
  }, [workflow, record, isArchived]);

  const runTransition = async (
    transition: CatalogWorkflowTransition,
    confirmed?: boolean,
  ): Promise<void> => {
    setRunningTransition(transition.name);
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
          setPendingConfirm({ transition, title, message });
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
      setRunningTransition(null);
    }
  };

  return (
    <div
      data-testid="workflow-status-bar"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2" aria-label={t("workflows.statusBarLabel")}>
        {stateOptions.map((opt) => {
          const isCurrent = opt.value === currentState;
          const isOptLocked = workflow.lockedStates.includes(opt.value);
          return (
            <Badge
              key={opt.value}
              variant={isCurrent ? "default" : "outline"}
              data-testid={`workflow-state-pill-${opt.value}`}
              aria-current={isCurrent ? "step" : undefined}
              className="gap-1.5"
            >
              {isOptLocked && isCurrent && <Lock className="h-3 w-3" aria-hidden="true" />}
              <span>{opt.label}</span>
            </Badge>
          );
        })}
        {isLocked && (
          <span
            data-testid="workflow-locked-badge"
            className="ms-1 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground"
          >
            <Lock className="h-3 w-3" aria-hidden="true" />
            <span>{t("workflows.lockedBadge")}</span>
          </span>
        )}
      </div>

      {availableTransitions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {availableTransitions.map((tr) => (
            <Button
              key={tr.name}
              type="button"
              size="sm"
              variant={tr.variant}
              disabled={runningTransition !== null}
              data-testid={`workflow-transition-${tr.name}`}
              onClick={() => {
                const start = (): void => {
                  void runTransition(tr);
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

      <Dialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
      >
        <DialogContent data-testid="workflow-confirm-dialog">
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
              data-testid="workflow-confirm-submit-btn"
              onClick={() => {
                const target = pendingConfirm;
                setPendingConfirm(null);
                if (target) {
                  void runTransition(target.transition, true);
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
