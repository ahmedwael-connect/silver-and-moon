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
import { validateNewRoleName } from "@/features/settings/role-matrix";

export interface NewRoleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingRoles: readonly string[];
  onCreateDraft: (roleName: string) => void;
}

export function NewRoleDialog({
  open,
  onOpenChange,
  existingRoles,
  onCreateDraft,
}: NewRoleDialogProps): ReactElement {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [errorKey, setErrorKey] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName("");
      setErrorKey(null);
    }
  }, [open]);

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault();
    const res = validateNewRoleName(name, existingRoles);
    if (!res.ok) {
      setErrorKey(`settings.roles.newDialog.errors.${res.error}`);
      return;
    }
    onCreateDraft(res.role);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("settings.roles.newDialog.title")}</DialogTitle>
          <DialogDescription>{t("settings.roles.newDialog.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="new-role-name-input">{t("settings.roles.newDialog.nameLabel")}</Label>
            <Input
              id="new-role-name-input"
              data-testid="new-role-name-input"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrorKey(null);
              }}
              placeholder={t("settings.roles.newDialog.namePlaceholder")}
              autoFocus
            />
            {errorKey && (
              <p className="text-sm text-destructive" role="alert">
                {t(errorKey)}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("settings.roles.newDialog.cancel")}
            </Button>
            <Button type="submit" data-testid="create-draft-role-btn">
              {t("settings.roles.newDialog.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
