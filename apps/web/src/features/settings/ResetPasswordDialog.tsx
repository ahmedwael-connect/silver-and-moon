import { useMutation } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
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
import { resetAdminUserPassword } from "@/lib/api/admin";
import { mapAdminError } from "./admin-errors";
import { PasswordInputWithGenerator } from "./PasswordInputWithGenerator";
import { validatePasswordValue } from "./user-form";

export interface ResetPasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  userEmail: string;
  userDisplayName: string;
}

export function ResetPasswordDialog({
  open,
  onOpenChange,
  userId,
  userEmail,
  userDisplayName,
}: ResetPasswordDialogProps): ReactElement {
  const { t } = useTranslation();
  const [newPassword, setNewPassword] = useState("");
  const [wasGenerated, setWasGenerated] = useState(false);
  const [revealedOncePassword, setRevealedOncePassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      // Security requirement: wipe any password from memory & DOM immediately on close.
      setNewPassword("");
      setWasGenerated(false);
      setRevealedOncePassword(null);
      setCopied(false);
      setFieldError(null);
      setBannerError(null);
    }
  }, [open]);

  const resetMutation = useMutation({
    mutationFn: (pw: string) => resetAdminUserPassword(userId, { newPassword: pw }),
    onSuccess: (_data, submittedPassword) => {
      toast.success(t("settings.users.detail.resetToast", { email: userEmail }));
      if (wasGenerated) {
        setRevealedOncePassword(submittedPassword);
        setNewPassword("");
      } else {
        setNewPassword("");
        onOpenChange(false);
      }
    },
    onError: (err) => {
      const mapped = mapAdminError(err, t);
      setBannerError(mapped.banner);
      setFieldError(mapped.fieldErrors["password"] ?? null);
    },
  });

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    setBannerError(null);
    const check = validatePasswordValue(newPassword, userEmail);
    if (!check.ok) {
      setFieldError(t(check.errorKey));
      return;
    }
    setFieldError(null);
    resetMutation.mutate(newPassword);
  }

  async function handleCopyRevealed(): Promise<void> {
    if (!revealedOncePassword) return;
    try {
      await navigator.clipboard.writeText(revealedOncePassword);
      setCopied(true);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {revealedOncePassword !== null ? (
          <>
            <DialogHeader>
              <DialogTitle>{t("settings.users.detail.resetSuccessTitle")}</DialogTitle>
              <DialogDescription>
                {t("settings.users.detail.resetSuccessDescription")}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/50 px-3 py-2">
                <code
                  data-testid="one-time-password-value"
                  className="break-all font-mono text-sm text-foreground"
                >
                  {revealedOncePassword}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopyRevealed()}
                  data-testid="copy-one-time-password-btn"
                >
                  {copied ? (
                    <>
                      <Check className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("settings.users.create.copiedPassword")}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("settings.users.create.copyPassword")}</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                onClick={() => onOpenChange(false)}
                data-testid="reset-password-done-btn"
              >
                {t("settings.users.detail.resetDone")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>
                {t("settings.users.detail.resetPasswordTitle", { name: userDisplayName })}
              </DialogTitle>
              <DialogDescription>
                {t("settings.users.detail.resetPasswordDescription")}
              </DialogDescription>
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

              <PasswordInputWithGenerator
                id="reset-user-password"
                label={t("settings.users.detail.newPasswordLabel")}
                value={newPassword}
                email={userEmail}
                wasGenerated={wasGenerated}
                disabled={resetMutation.isPending}
                {...(fieldError ? { error: fieldError } : {})}
                onChange={(val, generated) => {
                  setNewPassword(val);
                  setWasGenerated(generated);
                  if (fieldError) setFieldError(null);
                }}
              />

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={resetMutation.isPending}
                  onClick={() => onOpenChange(false)}
                >
                  {t("common.cancel")}
                </Button>
                <Button type="submit" disabled={resetMutation.isPending}>
                  {resetMutation.isPending
                    ? t("settings.users.detail.resetSubmitting")
                    : t("settings.users.detail.resetSubmit")}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
