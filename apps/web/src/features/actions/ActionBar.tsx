import type {
  ActionExecuteInput,
  CatalogAction,
  CatalogModel,
  CatalogWorkflow,
  CatalogWizard,
} from "@erp/shared";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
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
import { executeModelAction, executeRecordAction } from "@/lib/api/actions";
import { getErrorMessage } from "@/lib/errors";
import { evaluateActionVisibility, executeUiEffects } from "./effect-runner";
import { WizardModal } from "./WizardModal";

export interface ActionBarProps {
  actions: readonly CatalogAction[] | undefined;
  placement: "form" | "list";
  companyCode?: string;
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId?: string | null;
  formValues?: Record<string, string>;
  wizards?: readonly CatalogWizard[];
  catalogApps?: ReadonlyArray<{
    apiName: string;
    models: CatalogModel[];
    wizards?: CatalogWizard[];
  }>;
  disabled?: boolean;
  workflows?: readonly CatalogWorkflow[];
  onRefresh?: () => void | Promise<void>;
  onHighlightField?: (field: string, message?: string) => void;
}

interface PendingConfirmation {
  action: CatalogAction;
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

export function ActionBar({
  actions,
  placement,
  companyCode = "",
  companyId,
  appApiName,
  modelApiName,
  recordId = null,
  formValues,
  wizards,
  catalogApps = [],
  disabled = false,
  workflows,
  onRefresh,
  onHighlightField,
}: ActionBarProps): ReactElement | null {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [activeWizard, setActiveWizard] = useState<{
    wizard: CatalogWizard;
    initialValues?: Record<string, unknown>;
  } | null>(null);

  const availableWizards = useMemo(() => {
    if (wizards !== undefined) {
      return wizards;
    }
    return catalogApps.find((a) => a.apiName === appApiName)?.wizards ?? [];
  }, [wizards, catalogApps, appApiName]);

  const openWizardByName = (wizardName: string, initialValues?: Record<string, unknown>): void => {
    const found = availableWizards.find((w) => w.name === wizardName);
    if (!found) {
      toast.error(t("wizards.notFound"));
      return;
    }
    setActiveWizard({
      wizard: found,
      ...(initialValues !== undefined ? { initialValues } : {}),
    });
  };

  const workflowTransitionKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!workflows || workflows.length === 0) {
      return keys;
    }
    for (const wf of workflows) {
      for (const tr of wf.transitions) {
        keys.add(tr.name.trim().toLowerCase());
        keys.add(tr.label.trim().toLowerCase());
      }
    }
    return keys;
  }, [workflows]);

  const visibleActions = useMemo(() => {
    if (!actions || actions.length === 0) {
      return [];
    }
    return actions.filter((action) => {
      if (action.placement !== placement && action.placement !== "both") {
        return false;
      }
      if (placement === "form") {
        if (
          workflowTransitionKeys.size > 0 &&
          (workflowTransitionKeys.has(action.name.trim().toLowerCase()) ||
            workflowTransitionKeys.has(action.label.trim().toLowerCase()))
        ) {
          return false;
        }
        const loc = action.formLocation ?? "bar";
        if (loc !== "bar" && loc !== "both") {
          return false;
        }
        if (formValues !== undefined) {
          return evaluateActionVisibility(action.visibilityExpr, formValues);
        }
      }
      return true;
    });
  }, [actions, placement, formValues, workflowTransitionKeys]);

  if (visibleActions.length === 0) {
    return null;
  }

  async function runAction(action: CatalogAction, input: ActionExecuteInput): Promise<void> {
    setRunningAction(action.name);
    try {
      const response =
        recordId !== null
          ? await executeRecordAction({
              companyId,
              app: appApiName,
              model: modelApiName,
              id: recordId,
              actionName: action.name,
              input,
            })
          : await executeModelAction({
              companyId,
              app: appApiName,
              model: modelApiName,
              actionName: action.name,
              input,
            });

      await executeUiEffects(response.uiEffects, {
        navigate: (path) => {
          navigate(path);
        },
        toast: showToast,
        ...(onRefresh ? { onRefresh } : {}),
        ...(onHighlightField ? { onHighlightField } : {}),
        onConfirm: (title, message) => {
          setPendingConfirm({ action, title, message });
        },
        onOpenWizard: openWizardByName,
      });
    } catch (err) {
      toast.error(getErrorMessage(t, err));
    } finally {
      setRunningAction(null);
    }
  }

  function handleActionClick(action: CatalogAction): void {
    if (action.confirmMessage) {
      setPendingConfirm({
        action,
        title: action.confirmTitle ?? t("actions.confirmDefaultTitle"),
        message: action.confirmMessage,
      });
      return;
    }
    void runAction(action, {});
  }

  return (
    <>
      <div
        role="group"
        aria-label={t("actions.toolbarLabel")}
        data-testid={`action-bar-${placement}`}
        className="flex flex-wrap items-center gap-2"
      >
        {visibleActions.map((action) => {
          const isRunning = runningAction === action.name;
          return (
            <Button
              key={action.name}
              type="button"
              size="sm"
              variant={action.variant}
              disabled={disabled || runningAction !== null}
              data-testid={`action-btn-${action.name}`}
              onClick={() => handleActionClick(action)}
            >
              <span>{isRunning ? t("actions.running") : action.label}</span>
            </Button>
          );
        })}
      </div>

      <Dialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingConfirm(null);
          }
        }}
      >
        <DialogContent data-testid="action-confirm-dialog">
          <DialogHeader>
            <DialogTitle>{pendingConfirm?.title ?? t("actions.confirmDefaultTitle")}</DialogTitle>
            <DialogDescription>{pendingConfirm?.message ?? ""}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              data-testid="action-confirm-cancel-btn"
              onClick={() => setPendingConfirm(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant={pendingConfirm?.action.variant ?? "default"}
              data-testid="action-confirm-submit-btn"
              disabled={runningAction !== null}
              onClick={() => {
                if (!pendingConfirm) {
                  return;
                }
                const action = pendingConfirm.action;
                setPendingConfirm(null);
                void runAction(action, { confirmed: true });
              }}
            >
              {t("actions.confirmButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <WizardModal
        open={activeWizard !== null}
        wizard={activeWizard?.wizard ?? null}
        {...(activeWizard?.initialValues !== undefined
          ? { initialValues: activeWizard.initialValues }
          : {})}
        companyCode={companyCode}
        companyId={companyId}
        appApiName={appApiName}
        modelApiName={modelApiName}
        recordId={recordId}
        catalogApps={catalogApps}
        onClose={() => setActiveWizard(null)}
        {...(onRefresh ? { onRefresh } : {})}
        {...(onHighlightField ? { onHighlightField } : {})}
        onOpenWizard={openWizardByName}
      />
    </>
  );
}
