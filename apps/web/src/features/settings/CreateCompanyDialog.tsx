import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createAdminCompany } from "@/lib/api/admin";
import { queryKeys } from "@/lib/query-keys";
import { mapAdminError } from "./admin-errors";

export interface CreateCompanyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateCompanyDialog({
  open,
  onOpenChange,
}: CreateCompanyDialogProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setCode("");
      setName("");
      setFieldErrors({});
      setBannerError(null);
    }
  }, [open]);

  const createMutation = useMutation({
    mutationFn: createAdminCompany,
    onSuccess: (created) => {
      toast.success(t("settings.companies.create.createdToast", { name: created.name }));
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.companies() });
      onOpenChange(false);
    },
    onError: (err) => {
      const mapped = mapAdminError(err, t);
      setBannerError(mapped.banner);
      setFieldErrors(mapped.fieldErrors);
    },
  });

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    setBannerError(null);

    const nextErrors: Record<string, string> = {};
    const trimmedCode = code.trim();
    const trimmedName = name.trim();
    if (trimmedCode.length === 0 || trimmedCode.length > 32) {
      nextErrors["code"] = t("settings.companies.errors.codeRequired");
    }
    if (trimmedName.length === 0 || trimmedName.length > 120) {
      nextErrors["name"] = t("settings.companies.errors.nameRequired");
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    createMutation.mutate({ code: trimmedCode, name: trimmedName });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settings.companies.create.title")}</DialogTitle>
          <DialogDescription>{t("settings.companies.create.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {bannerError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {bannerError}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="create-company-code">{t("settings.companies.create.codeLabel")}</Label>
            <Input
              id="create-company-code"
              type="text"
              placeholder={t("settings.companies.create.codePlaceholder")}
              value={code}
              disabled={createMutation.isPending}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={fieldErrors["code"] ? true : undefined}
            />
            <p className="text-xs text-muted-foreground">
              {t("settings.companies.create.codeHelp")}
            </p>
            {fieldErrors["code"] && (
              <p role="alert" className="text-xs text-destructive">
                {fieldErrors["code"]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-company-name">{t("settings.companies.create.nameLabel")}</Label>
            <Input
              id="create-company-name"
              type="text"
              placeholder={t("settings.companies.create.namePlaceholder")}
              value={name}
              disabled={createMutation.isPending}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={fieldErrors["name"] ? true : undefined}
            />
            {fieldErrors["name"] && (
              <p role="alert" className="text-xs text-destructive">
                {fieldErrors["name"]}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={createMutation.isPending}
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending
                ? t("settings.companies.create.submitting")
                : t("settings.companies.create.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
