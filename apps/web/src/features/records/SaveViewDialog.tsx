import type { CreateSavedViewInput, SavedViewScope } from "@erp/shared";
import { type FormEvent, type ReactElement, useEffect, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface SaveViewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isAdmin: boolean;
  isBusy: boolean;
  onSubmit: (payload: Omit<CreateSavedViewInput, "config">) => void;
}

export function SaveViewDialog({
  open,
  onOpenChange,
  isAdmin,
  isBusy,
  onSubmit,
}: SaveViewDialogProps): ReactElement {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [scope, setScope] = useState<SavedViewScope>("personal");
  const [targetRole, setTargetRole] = useState("");
  const [isDefault, setIsDefault] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setScope("personal");
      setTargetRole("");
      setIsDefault(false);
    }
  }, [open]);

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      return;
    }
    onSubmit({
      name: trimmedName,
      scope,
      ...(scope === "role" ? { targetRole: targetRole.trim() } : {}),
      isDefault,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="save-view-dialog">
        <DialogHeader>
          <DialogTitle>{t("savedViews.dialogTitle")}</DialogTitle>
          <DialogDescription>{t("savedViews.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="save-view-name">{t("savedViews.nameLabel")}</Label>
            <Input
              id="save-view-name"
              data-testid="save-view-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("savedViews.namePlaceholder")}
              required
              maxLength={80}
            />
          </div>

          {isAdmin && (
            <div className="space-y-1.5">
              <Label htmlFor="save-view-scope">{t("savedViews.scopeLabel")}</Label>
              <select
                id="save-view-scope"
                data-testid="save-view-scope-select"
                value={scope}
                onChange={(e) => setScope(e.target.value as SavedViewScope)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="personal">{t("savedViews.scopePersonal")}</option>
                <option value="role">{t("savedViews.scopeRole")}</option>
                <option value="company">{t("savedViews.scopeCompany")}</option>
              </select>
            </div>
          )}

          {isAdmin && scope === "role" && (
            <div className="space-y-1.5">
              <Label htmlFor="save-view-role">{t("savedViews.targetRoleLabel")}</Label>
              <Input
                id="save-view-role"
                data-testid="save-view-role-input"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder={t("savedViews.targetRolePlaceholder")}
                required
                maxLength={60}
              />
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              id="save-view-default"
              type="checkbox"
              data-testid="save-view-default-checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            <Label htmlFor="save-view-default" className="text-sm font-normal">
              {t("savedViews.setAsDefault")}
            </Label>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isBusy}
            >
              {t("bulk.cancel")}
            </Button>
            <Button type="submit" disabled={isBusy} data-testid="save-view-submit-btn">
              {isBusy ? t("savedViews.saving") : t("savedViews.saveButton")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
