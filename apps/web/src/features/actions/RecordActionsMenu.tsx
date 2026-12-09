import type { ActionExecuteInput, CatalogAction, CatalogModel, CatalogWizard } from "@erp/shared";
import { Archive, ArchiveRestore, Copy, MoreHorizontal, Trash2 } from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { executeRecordAction } from "@/lib/api/actions";
import { ApiError } from "@/lib/errors";
import { evaluateActionVisibility, executeUiEffects } from "./effect-runner";
import { WizardModal } from "./WizardModal";

export interface RecordActionsMenuProps {
  actions: readonly CatalogAction[] | undefined;
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId: string;
  formValues: Record<string, string>;
  catalogApps: ReadonlyArray<{
    apiName: string;
    models: CatalogModel[];
    wizards?: CatalogWizard[];
  }>;
  canDuplicate: boolean;
  canDelete: boolean;
  canRestore: boolean;
  isSoftDelete: boolean;
  disabled?: boolean;
  isRestoring?: boolean;
  onDuplicate: () => void;
  onDeleteOrArchive: () => void;
  onRestore: () => void;
  onRefresh?: () => void | Promise<void>;
  onHighlightField?: (field: string, message?: string) => void;
}

export function RecordActionsMenu({
  actions,
  companyCode,
  companyId,
  appApiName,
  modelApiName,
  recordId,
  formValues,
  catalogApps,
  canDuplicate,
  canDelete,
  canRestore,
  isSoftDelete,
  disabled = false,
  isRestoring = false,
  onDuplicate,
  onDeleteOrArchive,
  onRestore,
  onRefresh,
  onHighlightField,
}: RecordActionsMenuProps): ReactElement | null {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    action: CatalogAction;
    title: string;
    message: string;
  } | null>(null);
  const [activeWizard, setActiveWizard] = useState<{
    wizard: CatalogWizard;
    initialValues?: Record<string, unknown>;
  } | null>(null);

  const availableWizards = useMemo(
    () => catalogApps.find((a) => a.apiName === appApiName)?.wizards ?? [],
    [catalogApps, appApiName],
  );

  const menuCustomActions = useMemo(() => {
    if (!actions || actions.length === 0) return [];
    return actions.filter((action) => {
      if (action.placement !== "form" && action.placement !== "both") {
        return false;
      }
      const loc = action.formLocation ?? "bar";
      if (loc !== "menu" && loc !== "both") {
        return false;
      }
      return evaluateActionVisibility(action.visibilityExpr, formValues);
    });
  }, [actions, formValues]);

  const hasAnyItem = menuCustomActions.length > 0 || canDuplicate || canDelete || canRestore;

  if (!hasAnyItem) {
    return null;
  }

  const runAction = async (action: CatalogAction, input: ActionExecuteInput): Promise<void> => {
    setRunningAction(action.name);
    try {
      const res = await executeRecordAction({
        companyId,
        app: appApiName,
        model: modelApiName,
        id: recordId,
        actionName: action.name,
        input,
      });
      await executeUiEffects(res.uiEffects, {
        navigate: (path) => {
          navigate(path);
        },
        toast: (msg, variant) => {
          if (variant === "success") toast.success(msg);
          else if (variant === "warning") toast.warning(msg);
          else if (variant === "error") toast.error(msg);
          else if (variant === "info") toast.info(msg);
          else toast(msg);
        },
        ...(onRefresh ? { onRefresh } : {}),
        ...(onHighlightField ? { onHighlightField } : {}),
        onOpenWizard: (wizardName, initialValues) => {
          const found = availableWizards.find((w) => w.name === wizardName);
          if (!found) {
            toast.error(t("wizards.notFound"));
            return;
          }
          setActiveWizard({
            wizard: found,
            ...(initialValues !== undefined ? { initialValues } : {}),
          });
        },
        onConfirm: (title, message) => {
          setPendingConfirm({ action, title, message });
        },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        toast.error(err.message);
      } else {
        toast.error(t("actions.executionFailed"));
      }
    } finally {
      setRunningAction(null);
    }
  };

  const handleActionClick = (action: CatalogAction): void => {
    if (action.confirmMessage) {
      setPendingConfirm({
        action,
        title: action.confirmTitle ?? action.label,
        message: action.confirmMessage,
      });
      return;
    }
    void runAction(action, {});
  };

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || runningAction !== null}
            aria-label={t("form.moreActions")}
            data-testid="record-more-actions-btn"
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" data-testid="record-more-actions-menu">
          {menuCustomActions.map((action) => (
            <DropdownMenuItem
              key={action.name}
              data-testid={`record-action-menu-${action.name}`}
              disabled={disabled || runningAction !== null}
              onSelect={() => handleActionClick(action)}
            >
              <span>{action.label}</span>
            </DropdownMenuItem>
          ))}
          {menuCustomActions.length > 0 && (canDuplicate || canDelete || canRestore) && (
            <DropdownMenuSeparator />
          )}
          {canDuplicate && (
            <DropdownMenuItem
              data-testid="duplicate-record-btn"
              disabled={disabled}
              onSelect={onDuplicate}
            >
              <Copy className="me-2 h-4 w-4" aria-hidden="true" />
              <span>{t("form.duplicateRecord")}</span>
            </DropdownMenuItem>
          )}
          {canRestore && (
            <DropdownMenuItem
              data-testid="restore-record-btn"
              disabled={disabled || isRestoring}
              onSelect={onRestore}
            >
              <ArchiveRestore className="me-2 h-4 w-4" aria-hidden="true" />
              <span>{isRestoring ? t("records.restoring") : t("records.restore")}</span>
            </DropdownMenuItem>
          )}
          {canDelete && (
            <DropdownMenuItem
              data-testid={isSoftDelete ? "archive-record-btn" : "delete-record-btn"}
              disabled={disabled}
              onSelect={onDeleteOrArchive}
              className="text-destructive focus:text-destructive"
            >
              {isSoftDelete ? (
                <Archive className="me-2 h-4 w-4" aria-hidden="true" />
              ) : (
                <Trash2 className="me-2 h-4 w-4" aria-hidden="true" />
              )}
              <span>{isSoftDelete ? t("records.archive") : t("form.delete")}</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
      >
        <DialogContent data-testid="action-menu-confirm-dialog">
          <DialogHeader>
            <DialogTitle>{pendingConfirm?.title}</DialogTitle>
            <DialogDescription>{pendingConfirm?.message}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingConfirm(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (pendingConfirm) {
                  const target = pendingConfirm.action;
                  setPendingConfirm(null);
                  void runAction(target, { confirmed: true });
                }
              }}
            >
              {t("common.confirm")}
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
        catalogApps={catalogApps}
        onClose={() => setActiveWizard(null)}
        {...(onRefresh ? { onRefresh } : {})}
        {...(onHighlightField ? { onHighlightField } : {})}
      />
    </>
  );
}
