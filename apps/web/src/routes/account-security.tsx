import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, KeyRound, Laptop, LogOut, Shield } from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatAdminTimestamp } from "@/features/settings/format-timestamp";
import {
  changeOwnPassword,
  listMySessions,
  revokeMySession,
  revokeOtherSessions,
} from "@/lib/api/me";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export function AccountSecurityPage(): ReactElement {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const sessionsQuery = useQuery({
    queryKey: queryKeys.me.sessions(),
    queryFn: listMySessions,
  });

  const revokeOneMutation = useMutation({
    mutationFn: (sessionId: string) => revokeMySession(sessionId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.me.sessions() });
      toast.success(t("account.sessionRevokedToast"));
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : t("account.sessionRevokeError"));
    },
  });

  const revokeOthersMutation = useMutation({
    mutationFn: revokeOtherSessions,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.me.sessions() });
      toast.success(t("account.otherSessionsRevokedToast"));
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : t("account.sessionRevokeError"));
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: changeOwnPassword,
    onSuccess: async () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setFormError(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.me.sessions() });
      toast.success(t("account.passwordChangedToast"));
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === "INVALID_CREDENTIALS") {
        setFormError(t("account.invalidCurrentPassword"));
      } else if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError(t("account.passwordChangeError"));
      }
    },
  });

  const handlePasswordSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setFormError(null);

    if (currentPassword.length === 0) {
      setFormError(t("account.currentPasswordRequired"));
      return;
    }
    if (newPassword.length < PASSWORD_MIN_LENGTH || newPassword.length > PASSWORD_MAX_LENGTH) {
      setFormError(
        t("account.passwordLengthError", {
          min: PASSWORD_MIN_LENGTH,
          max: PASSWORD_MAX_LENGTH,
        }),
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError(t("account.passwordMismatch"));
      return;
    }

    changePasswordMutation.mutate({ currentPassword, newPassword });
  };

  const sessions = sessionsQuery.data?.data ?? [];
  const hasOtherSessions = sessions.some((s) => !s.isCurrent);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-card text-card-foreground px-4">
        <div className="flex items-center gap-3">
          <Link to="/" className="flex items-center gap-2 text-base font-semibold">
            <span dir="ltr">{t("brand.name")}</span>
          </Link>
          <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
            {t("account.securityBadge")}
          </span>
        </div>
        <div className="flex items-center gap-1 sm:gap-2">
          <ThemeSwitcher />
          <LanguageSwitcher />
          <Button asChild variant="outline" size="sm">
            <Link to="/" data-testid="account-back-link">
              <ArrowLeft className="me-1.5 h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              <span>{t("account.backToApp")}</span>
            </Link>
          </Button>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
        <div className="flex items-center gap-2">
          <Shield className="h-6 w-6 text-foreground" aria-hidden="true" />
          <h1 className="text-2xl font-bold tracking-tight">{t("account.securityTitle")}</h1>
        </div>

        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Laptop className="h-5 w-5" aria-hidden="true" />
                <span>{t("account.sessionsTitle")}</span>
              </CardTitle>
              <CardDescription>{t("account.sessionsSubtitle")}</CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="revoke-other-sessions-btn"
              disabled={!hasOtherSessions || revokeOthersMutation.isPending}
              onClick={() => revokeOthersMutation.mutate()}
            >
              <LogOut className="me-1.5 h-4 w-4" aria-hidden="true" />
              <span>{t("account.signOutOthers")}</span>
            </Button>
          </CardHeader>
          <CardContent>
            {sessionsQuery.isLoading ? (
              <PageLoading />
            ) : sessionsQuery.isError ? (
              <ErrorState
                title={t("account.sessionsLoadError")}
                error={sessionsQuery.error}
                onRetry={() => void sessionsQuery.refetch()}
              />
            ) : sessions.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("account.noSessions")}</p>
            ) : (
              <div
                role="region"
                aria-label={t("account.sessionsTableLabel")}
                tabIndex={0}
                className="overflow-x-auto rounded-md border border-border"
              >
                <table className="w-full border-collapse text-start text-sm">
                  <thead className="border-b border-border bg-muted/50 text-xs font-medium text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 text-start">
                        {t("account.colDevice")}
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-start">
                        {t("account.colIp")}
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-start">
                        {t("account.colCreated")}
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-start">
                        {t("account.colExpires")}
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-start">
                        {t("account.colStatus")}
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-end">
                        {t("account.colActions")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sessions.map((session) => (
                      <tr key={session.id} data-testid={`session-row-${session.id}`}>
                        <td className="max-w-[240px] truncate px-3 py-2.5 font-medium">
                          {session.userAgent || t("account.unknownDevice")}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-muted-foreground">
                          {session.ipAddress ?? "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                          {formatAdminTimestamp(session.createdAt, Date.now(), i18n.language)
                            ?.exact ?? "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                          {formatAdminTimestamp(session.expiresAt, Date.now(), i18n.language)
                            ?.exact ?? "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {session.isCurrent ? (
                            <Badge variant="default" data-testid="current-session-badge">
                              {t("account.currentSession")}
                            </Badge>
                          ) : (
                            <Badge variant="secondary">{t("account.activeSession")}</Badge>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-end">
                          {!session.isCurrent && (
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              data-testid="revoke-session-btn"
                              disabled={revokeOneMutation.isPending}
                              onClick={() => revokeOneMutation.mutate(session.id)}
                            >
                              {t("account.revokeSession")}
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
              <span>{t("account.changePasswordTitle")}</span>
            </CardTitle>
            <CardDescription>{t("account.changePasswordSubtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePasswordSubmit} className="max-w-md space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive dark:text-red-300"
                >
                  {formError}
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="account-current-password">{t("account.currentPassword")}</Label>
                <Input
                  id="account-current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="account-new-password">{t("account.newPassword")}</Label>
                <Input
                  id="account-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="account-confirm-password">{t("account.confirmPassword")}</Label>
                <Input
                  id="account-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                data-testid="account-change-password-submit"
                disabled={changePasswordMutation.isPending}
              >
                {t("account.updatePasswordBtn")}
              </Button>
            </form>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
