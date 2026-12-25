import type { AdminCompanyDto } from "@erp/shared";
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
import { updateAdminCompany } from "@/lib/api/admin";
import { queryKeys } from "@/lib/query-keys";
import { mapAdminError } from "./admin-errors";

export interface EditCompanyDialogProps {
  company: AdminCompanyDto | null;
  onClose: () => void;
}

export function EditCompanyDialog({ company, onClose }: EditCompanyDialogProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [fiscalLockDate, setFiscalLockDate] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);

  useEffect(() => {
    if (company) {
      setName(company.name);
      setIsActive(company.isActive);
      setFiscalLockDate(company.fiscalLockDate ?? "");
      setFieldErrors({});
      setBannerError(null);
    }
  }, [company]);

  const updateMutation = useMutation({
    mutationFn: (payload: {
      companyId: string;
      name: string;
      isActive: boolean;
      fiscalLockDate: string | null;
    }) =>
      updateAdminCompany(payload.companyId, {
        name: payload.name,
        isActive: payload.isActive,
        fiscalLockDate: payload.fiscalLockDate,
      }),
    onSuccess: (updated) => {
      toast.success(t("settings.companies.edit.savedToast", { name: updated.name }));
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.companies() });
      onClose();
    },
    onError: (err) => {
      const mapped = mapAdminError(err, t);
      setBannerError(mapped.banner);
      setFieldErrors(mapped.fieldErrors);
    },
  });

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    if (!company) return;
    setBannerError(null);

    const trimmedName = name.trim();
    if (trimmedName.length === 0 || trimmedName.length > 120) {
      setFieldErrors({ name: t("settings.companies.errors.nameRequired") });
      return;
    }

    setFieldErrors({});
    const trimmedLockDate = fiscalLockDate.trim();
    updateMutation.mutate({
      companyId: company.id,
      name: trimmedName,
      isActive,
      fiscalLockDate: trimmedLockDate.length > 0 ? trimmedLockDate : null,
    });
  }

  const initialLockDate = company?.fiscalLockDate ?? "";
  const isDirty = company
    ? name.trim() !== company.name ||
      isActive !== company.isActive ||
      fiscalLockDate.trim() !== initialLockDate
    : false;

  return (
    <Dialog
      open={company !== null}
      onOpenChange={(open) => {
        if (!open && !updateMutation.isPending) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settings.companies.edit.title")}</DialogTitle>
          <DialogDescription>{t("settings.companies.edit.description")}</DialogDescription>
        </DialogHeader>

        {company && (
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
              <Label htmlFor="edit-company-code">{t("settings.companies.edit.codeLabel")}</Label>
              <Input id="edit-company-code" type="text" value={company.code} disabled />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-company-name">{t("settings.companies.edit.nameLabel")}</Label>
              <Input
                id="edit-company-name"
                type="text"
                value={name}
                disabled={updateMutation.isPending}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={fieldErrors["name"] ? true : undefined}
              />
              {fieldErrors["name"] && (
                <p role="alert" className="text-xs text-destructive">
                  {fieldErrors["name"]}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-company-fiscal-lock-date">
                {t("settings.companies.fiscalLockDate")}
              </Label>
              <Input
                id="edit-company-fiscal-lock-date"
                type="date"
                value={fiscalLockDate}
                disabled={updateMutation.isPending}
                data-testid="edit-company-fiscal-lock-date-input"
                onChange={(e) => setFiscalLockDate(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t("settings.companies.fiscalLockDateHint")}
              </p>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isActive}
                disabled={updateMutation.isPending}
                onChange={(e) => setIsActive(e.target.checked)}
                data-testid="edit-company-active-checkbox"
                className="h-4 w-4 rounded border-input"
              />
              <span>{t("settings.companies.edit.activeLabel")}</span>
            </label>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={updateMutation.isPending}
                onClick={onClose}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={!isDirty || updateMutation.isPending}>
                {updateMutation.isPending
                  ? t("settings.companies.edit.submitting")
                  : t("settings.companies.edit.submit")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
