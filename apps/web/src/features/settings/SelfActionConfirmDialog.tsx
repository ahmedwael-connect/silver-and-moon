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
import type { SelfActionKind } from "./self-protection";

export interface SelfActionConfirmDialogProps {
  kind: Exclude<SelfActionKind, "none"> | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function SelfActionConfirmDialog({
  kind,
  pending,
  onCancel,
  onConfirm,
}: SelfActionConfirmDialogProps): ReactElement {
  const { t } = useTranslation();
  const open = kind !== null;

  const title =
    kind === "self_deactivate"
      ? t("settings.users.selfAction.deactivateTitle")
      : t("settings.users.selfAction.removeAdminTitle");
  const body =
    kind === "self_deactivate"
      ? t("settings.users.selfAction.deactivateBody")
      : t("settings.users.selfAction.removeAdminBody");
  const confirmLabel =
    kind === "self_deactivate"
      ? t("settings.users.selfAction.deactivateConfirm")
      : t("settings.users.selfAction.removeAdminConfirm");

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !pending) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={onConfirm}
            data-testid="confirm-self-action-btn"
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
