import type { ReactElement } from "react";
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

export interface DeleteRecordDialogProps {
  open: boolean;
  modelLabel: string;
  isDeleting: boolean;
  isSoftDelete?: boolean;
  errorMessage: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DeleteRecordDialog({
  open,
  modelLabel,
  isDeleting,
  isSoftDelete = false,
  errorMessage,
  onConfirm,
  onCancel,
}: DeleteRecordDialogProps): ReactElement {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onCancel();
        }
      }}
    >
      <DialogContent data-testid="delete-record-dialog">
        <DialogHeader>
          <DialogTitle>
            {isSoftDelete ? t("records.archiveDialog.title") : t("form.deleteDialog.title")}
          </DialogTitle>
          <DialogDescription>
            {isSoftDelete
              ? t("records.archiveDialog.description", { model: modelLabel })
              : t("form.deleteDialog.description", { model: modelLabel })}
          </DialogDescription>
        </DialogHeader>
        {errorMessage && (
          <p
            role="alert"
            data-testid="delete-dialog-error"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {errorMessage}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isDeleting}
            data-testid="delete-cancel-btn"
            onClick={onCancel}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={isDeleting}
            data-testid="delete-confirm-btn"
            onClick={onConfirm}
          >
            {isDeleting
              ? isSoftDelete
                ? t("records.archiving")
                : t("form.deleting")
              : isSoftDelete
                ? t("records.archiveDialog.confirm")
                : t("form.actions.confirmDelete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface ConflictDialogProps {
  open: boolean;
  isPending: boolean;
  onReload: () => void;
  onOverwrite: () => void;
  onCancel: () => void;
}

export function ConflictDialog({
  open,
  isPending,
  onReload,
  onOverwrite,
  onCancel,
}: ConflictDialogProps): ReactElement {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onCancel();
        }
      }}
    >
      <DialogContent data-testid="conflict-dialog">
        <DialogHeader>
          <DialogTitle>{t("form.conflict.title")}</DialogTitle>
          <DialogDescription>{t("form.conflict.description")}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            data-testid="conflict-cancel-btn"
            onClick={onCancel}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={isPending}
            data-testid="conflict-reload-btn"
            onClick={onReload}
          >
            {t("form.actions.reload")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={isPending}
            data-testid="conflict-overwrite-btn"
            onClick={onOverwrite}
          >
            {t("form.actions.overwrite")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
