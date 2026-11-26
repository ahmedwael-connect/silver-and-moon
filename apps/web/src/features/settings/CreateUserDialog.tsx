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
import { createAdminUser } from "@/lib/api/admin";
import { queryKeys } from "@/lib/query-keys";
import { mapAdminError } from "./admin-errors";
import { PasswordInputWithGenerator } from "./PasswordInputWithGenerator";
import { RoleTagInput } from "./RoleTagInput";
import { buildCreateUserPayload, validateCreateUserForm } from "./user-form";

export interface CreateUserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companies: AdminCompanyDto[];
  roleSuggestions: string[];
  onCreated?: (userId: string) => void;
}

export function CreateUserDialog({
  open,
  onOpenChange,
  companies,
  roleSuggestions,
  onCreated,
}: CreateUserDialogProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const activeCompanies = companies.filter((c) => c.isActive);
  const firstActiveCompanyId = activeCompanies[0]?.id ?? null;

  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [passwordGenerated, setPasswordGenerated] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  const [companyIds, setCompanyIds] = useState<string[]>(
    firstActiveCompanyId ? [firstActiveCompanyId] : [],
  );
  const [defaultCompanyId, setDefaultCompanyId] = useState<string | null>(firstActiveCompanyId);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      // Clear sensitive password and form state immediately when dialog closes.
      setEmail("");
      setDisplayName("");
      setPassword("");
      setPasswordGenerated(false);
      setRoles([]);
      setCompanyIds(firstActiveCompanyId ? [firstActiveCompanyId] : []);
      setDefaultCompanyId(firstActiveCompanyId);
      setFieldErrors({});
      setBannerError(null);
    } else if (companyIds.length === 0 && firstActiveCompanyId) {
      setCompanyIds([firstActiveCompanyId]);
      setDefaultCompanyId(firstActiveCompanyId);
    }
  }, [open, firstActiveCompanyId, companyIds.length]);

  const createMutation = useMutation({
    mutationFn: createAdminUser,
    onSuccess: (created) => {
      toast.success(t("settings.users.create.createdToast", { email: created.email }));
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.usersAll() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.companies() });
      setPassword("");
      setPasswordGenerated(false);
      onOpenChange(false);
      onCreated?.(created.id);
    },
    onError: (err) => {
      const mapped = mapAdminError(err, t);
      setBannerError(mapped.banner);
      setFieldErrors(mapped.fieldErrors);
    },
  });

  function toggleCompany(companyId: string): void {
    setCompanyIds((prev) => {
      const exists = prev.includes(companyId);
      const next = exists ? prev.filter((id) => id !== companyId) : [...prev, companyId];
      if (exists && defaultCompanyId === companyId) {
        setDefaultCompanyId(next[0] ?? null);
      } else if (!exists && !defaultCompanyId) {
        setDefaultCompanyId(companyId);
      }
      return next;
    });
  }

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    setBannerError(null);

    const formState = {
      email,
      displayName,
      password,
      roles,
      companyIds,
      defaultCompanyId,
    };
    const validation = validateCreateUserForm(formState, {
      requireCompany: activeCompanies.length > 0,
    });
    if (Object.keys(validation).length > 0) {
      const translated: Record<string, string> = {};
      for (const [field, key] of Object.entries(validation)) {
        translated[field] = t(key);
      }
      setFieldErrors(translated);
      return;
    }

    setFieldErrors({});
    createMutation.mutate(buildCreateUserPayload(formState));
  }

  const selectedCompanies = companies.filter((c) => companyIds.includes(c.id));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("settings.users.create.title")}</DialogTitle>
          <DialogDescription>{t("settings.users.create.description")}</DialogDescription>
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
            <Label htmlFor="create-user-email">{t("settings.users.create.emailLabel")}</Label>
            <Input
              id="create-user-email"
              type="email"
              autoComplete="off"
              placeholder={t("settings.users.create.emailPlaceholder")}
              value={email}
              disabled={createMutation.isPending}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={fieldErrors["email"] ? true : undefined}
            />
            {fieldErrors["email"] && (
              <p role="alert" className="text-xs text-destructive">
                {fieldErrors["email"]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-user-display-name">
              {t("settings.users.create.displayNameLabel")}
            </Label>
            <Input
              id="create-user-display-name"
              type="text"
              placeholder={t("settings.users.create.displayNamePlaceholder")}
              value={displayName}
              disabled={createMutation.isPending}
              onChange={(e) => setDisplayName(e.target.value)}
              aria-invalid={fieldErrors["displayName"] ? true : undefined}
            />
            {fieldErrors["displayName"] && (
              <p role="alert" className="text-xs text-destructive">
                {fieldErrors["displayName"]}
              </p>
            )}
          </div>

          <PasswordInputWithGenerator
            id="create-user-password"
            label={t("settings.users.create.passwordLabel")}
            value={password}
            email={email}
            wasGenerated={passwordGenerated}
            disabled={createMutation.isPending}
            {...(fieldErrors["password"] ? { error: fieldErrors["password"] } : {})}
            onChange={(nextVal, generated) => {
              setPassword(nextVal);
              setPasswordGenerated(generated);
            }}
          />

          <RoleTagInput
            id="create-user-roles"
            label={t("settings.users.create.rolesLabel")}
            roles={roles}
            suggestions={roleSuggestions}
            disabled={createMutation.isPending}
            {...(fieldErrors["roles"] ? { error: fieldErrors["roles"] } : {})}
            onChange={setRoles}
          />

          {activeCompanies.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium leading-none">
                {t("settings.users.create.companiesLabel")}
              </legend>
              <div className="space-y-1.5 rounded-md border border-border p-3">
                {activeCompanies.map((company) => {
                  const checked = companyIds.includes(company.id);
                  return (
                    <label
                      key={company.id}
                      className="flex cursor-pointer items-center gap-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={createMutation.isPending}
                        onChange={() => toggleCompany(company.id)}
                        className="h-4 w-4 rounded border-input"
                      />
                      <span className="font-medium">{company.name}</span>
                      <span className="text-xs text-muted-foreground">{company.code}</span>
                    </label>
                  );
                })}
              </div>
              {fieldErrors["companyIds"] && (
                <p role="alert" className="text-xs text-destructive">
                  {fieldErrors["companyIds"]}
                </p>
              )}

              {selectedCompanies.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <Label htmlFor="create-user-default-company">
                    {t("settings.users.create.defaultCompanyLabel")}
                  </Label>
                  <select
                    id="create-user-default-company"
                    value={defaultCompanyId ?? ""}
                    disabled={createMutation.isPending}
                    onChange={(e) => setDefaultCompanyId(e.target.value || null)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {selectedCompanies.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.name}
                      </option>
                    ))}
                  </select>
                  {fieldErrors["defaultCompanyId"] && (
                    <p role="alert" className="text-xs text-destructive">
                      {fieldErrors["defaultCompanyId"]}
                    </p>
                  )}
                </div>
              )}
            </fieldset>
          )}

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
                ? t("settings.users.create.submitting")
                : t("settings.users.create.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
