import { type CatalogModel, PRINT_BATCH_MAX_RECORDS } from "@erp/shared";
import { AlertCircle, Archive, ArchiveRestore, Pencil, Printer, Trash2, X } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getBulkEditableFields } from "./bulk-views-helpers";

export interface BulkErrorState {
  reason: string;
  failedRecordId?: string;
}

export interface BulkActionBarProps {
  model: CatalogModel;
  selectedIds: readonly string[];
  isBusy: boolean;
  bulkError: BulkErrorState | null;
  onDismissError: () => void;
  onClearSelection: () => void;
  onOpenBulkEdit: () => void;
  onBulkArchive: () => void;
  onBulkRestore: () => void;
  onBulkDelete: () => void;
  onBulkAction?: (actionName: string) => void;
  onBulkPrint?: (templateName: string) => void;
  isPrinting?: boolean;
}

export function BulkActionBar({
  model,
  selectedIds,
  isBusy,
  bulkError,
  onDismissError,
  onClearSelection,
  onOpenBulkEdit,
  onBulkArchive,
  onBulkRestore,
  onBulkDelete,
  onBulkAction,
  onBulkPrint,
  isPrinting = false,
}: BulkActionBarProps): ReactElement | null {
  const { t } = useTranslation();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [selectedPrintTemplate, setSelectedPrintTemplate] = useState("");

  const selectedCount = selectedIds.length;
  if (selectedCount === 0 && !bulkError) {
    return null;
  }

  const editableFields = getBulkEditableFields(model);
  const canUpdate = model.permissions.update;
  const canDelete = model.permissions.delete;
  const bulkActions = (model.actions ?? []).filter(
    (a) => a.placement === "list" || a.placement === "both",
  );
  const printTemplates = model.printTemplates ?? [];
  const printLimitExceeded = selectedCount > PRINT_BATCH_MAX_RECORDS;
  const activePrintTemplateName = selectedPrintTemplate || printTemplates[0]?.name || "";

  return (
    <div className="space-y-2" data-testid="bulk-action-container">
      {selectedCount > 0 && (
        <div
          role="region"
          aria-label={t("bulk.selectedCount", { count: selectedCount })}
          data-testid="bulk-action-bar"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-primary/30 bg-primary/5 px-3 py-2"
        >
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-foreground" data-testid="bulk-selected-count">
              {t("bulk.selectedCount", { count: selectedCount })}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onClick={onClearSelection}
              data-testid="bulk-clear-btn"
              className="h-7 px-2 text-xs"
            >
              {t("bulk.clearSelection")}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canUpdate && editableFields.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={onOpenBulkEdit}
                data-testid="bulk-edit-btn"
                className="gap-1.5"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("bulk.edit")}</span>
              </Button>
            )}

            {canDelete && model.softDelete && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={onBulkArchive}
                data-testid="bulk-archive-btn"
                className="gap-1.5"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("bulk.archive")}</span>
              </Button>
            )}

            {(canUpdate || canDelete) && model.softDelete && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={onBulkRestore}
                data-testid="bulk-restore-btn"
                className="gap-1.5"
              >
                <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("bulk.restore")}</span>
              </Button>
            )}

            {onBulkAction &&
              bulkActions.map((action) => (
                <Button
                  key={action.name}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => onBulkAction(action.name)}
                  data-testid={`bulk-action-btn-${action.name}`}
                >
                  {action.label}
                </Button>
              ))}

            {onBulkPrint && printTemplates.length > 0 && (
              <div className="flex items-center gap-1.5">
                {printTemplates.length > 1 && (
                  <select
                    aria-label={t("bulk.printTemplateLabel")}
                    data-testid="bulk-print-template-select"
                    value={activePrintTemplateName}
                    disabled={isBusy || isPrinting || printLimitExceeded}
                    onChange={(e) => setSelectedPrintTemplate(e.target.value)}
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  >
                    {printTemplates.map((pt) => (
                      <option key={pt.name} value={pt.name}>
                        {pt.label}
                      </option>
                    ))}
                  </select>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy || isPrinting || printLimitExceeded || !activePrintTemplateName}
                  title={
                    printLimitExceeded
                      ? t("bulk.printLimitExceeded", { max: PRINT_BATCH_MAX_RECORDS })
                      : undefined
                  }
                  onClick={() => onBulkPrint(activePrintTemplateName)}
                  data-testid="bulk-print-btn"
                  className="gap-1.5"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isPrinting ? t("bulk.printing") : t("bulk.printPdf")}</span>
                </Button>
              </div>
            )}

            {canDelete && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={isBusy}
                onClick={() => setConfirmDeleteOpen(true)}
                data-testid="bulk-delete-btn"
                className="gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("bulk.delete")}</span>
              </Button>
            )}
          </div>
        </div>
      )}

      {bulkError && (
        <div
          role="alert"
          data-testid="bulk-error-banner"
          className="flex items-start justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-medium">{bulkError.reason}</p>
              {bulkError.failedRecordId && (
                <p className="text-xs" data-testid="bulk-error-record-id">
                  {t("bulk.failedRecordDetail", { id: bulkError.failedRecordId })}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label={t("list.dismissNotice")}
            onClick={onDismissError}
            className="rounded p-0.5 hover:bg-destructive/15 focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <Dialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("bulk.confirmDeleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("bulk.confirmDeleteDescription", { count: selectedCount })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmDeleteOpen(false)}
              disabled={isBusy}
            >
              {t("bulk.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="bulk-delete-confirm-btn"
              disabled={isBusy}
              onClick={() => {
                setConfirmDeleteOpen(false);
                onBulkDelete();
              }}
            >
              {t("bulk.confirmDeleteAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
