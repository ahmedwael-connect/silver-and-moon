import { useMutation, useQuery } from "@tanstack/react-query";
import { Mail, Send } from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { validateTestEmailForm } from "@/features/notifications/notifications-helpers";
import { fetchSmtpStatus, sendTestEmail } from "@/lib/api/notifications";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

export function SettingsNotificationsPage(): ReactElement {
  const { t } = useTranslation();
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    mode: "smtp" | "capture";
    messageId: string | null;
  } | null>(null);

  const statusQuery = useQuery({
    queryKey: queryKeys.admin.notificationsStatus(),
    queryFn: ({ signal }) => fetchSmtpStatus(signal),
  });

  const testEmailMutation = useMutation({
    mutationFn: sendTestEmail,
    onSuccess: (res) => {
      setFormError(null);
      setLastResult({ mode: res.mode, messageId: res.messageId });
      toast.success(
        res.mode === "capture"
          ? t("settings.notifications.testSentCapture")
          : t("settings.notifications.testSentSmtp"),
      );
    },
    onError: (err) => {
      const msg = getErrorMessage(t, err);
      setFormError(msg);
      toast.error(msg);
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const validation = validateTestEmailForm({ to, subject, text });
    if (!validation.ok) {
      setFormError(t(`settings.notifications.validation.${validation.field}`));
      return;
    }
    setFormError(null);
    testEmailMutation.mutate(validation.data);
  };

  if (statusQuery.isLoading) {
    return <PageLoading />;
  }

  if (statusQuery.isError) {
    return (
      <ErrorState
        error={statusQuery.error}
        onRetry={() => {
          void statusQuery.refetch();
        }}
      />
    );
  }

  const status = statusQuery.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("settings.notifications.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("settings.notifications.subtitle")}</p>
      </div>

      <section
        aria-labelledby="smtp-status-heading"
        className="rounded-lg border border-border bg-card p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
          <div className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            <h2 id="smtp-status-heading" className="text-base font-semibold">
              {t("settings.notifications.smtpHeading")}
            </h2>
          </div>
          <span
            data-testid="smtp-configured-badge"
            className={cn(
              "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
              status?.configured
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
            )}
          >
            {status?.configured
              ? t("settings.notifications.modeSmtp")
              : t("settings.notifications.modeCapture")}
          </span>
        </div>

        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs text-muted-foreground">
              {t("settings.notifications.hostLabel")}
            </dt>
            <dd className="mt-1 font-medium" dir="ltr">
              {status?.host ?? t("settings.notifications.notConfigured")}
            </dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs text-muted-foreground">
              {t("settings.notifications.portLabel")}
            </dt>
            <dd className="mt-1 font-medium" dir="ltr">
              {status?.port !== null && status?.port !== undefined
                ? String(status.port)
                : t("settings.notifications.notConfigured")}
            </dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs text-muted-foreground">
              {t("settings.notifications.secureLabel")}
            </dt>
            <dd className="mt-1 font-medium">
              {status?.secure ? t("common.yes") : t("common.no")}
            </dd>
          </div>
          <div className="rounded-md border border-border p-3">
            <dt className="text-xs text-muted-foreground">
              {t("settings.notifications.fromLabel")}
            </dt>
            <dd className="mt-1 truncate font-medium" dir="ltr">
              {status?.from ?? ""}
            </dd>
          </div>
        </dl>
      </section>

      <section
        aria-labelledby="test-email-heading"
        className="rounded-lg border border-border bg-card p-5"
      >
        <h2 id="test-email-heading" className="text-base font-semibold">
          {t("settings.notifications.testHeading")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("settings.notifications.testDescription")}
        </p>

        <form onSubmit={handleSubmit} className="mt-4 max-w-lg space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="test-email-to">{t("settings.notifications.toLabel")}</Label>
            <Input
              id="test-email-to"
              data-testid="test-email-to"
              type="email"
              dir="ltr"
              required
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder={t("settings.notifications.toPlaceholder")}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="test-email-subject">{t("settings.notifications.subjectLabel")}</Label>
            <Input
              id="test-email-subject"
              data-testid="test-email-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={t("settings.notifications.subjectPlaceholder")}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="test-email-text">{t("settings.notifications.bodyLabel")}</Label>
            <Input
              id="test-email-text"
              data-testid="test-email-text"
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("settings.notifications.bodyPlaceholder")}
            />
          </div>

          {formError !== null && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}

          {lastResult !== null && (
            <div
              data-testid="test-email-result"
              className="rounded-md border border-border bg-muted/40 p-3 text-sm"
            >
              {lastResult.mode === "capture"
                ? t("settings.notifications.testSentCapture")
                : t("settings.notifications.testSentSmtp")}
            </div>
          )}

          <Button
            type="submit"
            data-testid="test-email-submit"
            disabled={testEmailMutation.isPending}
            className="gap-2"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>
              {testEmailMutation.isPending
                ? t("settings.notifications.sending")
                : t("settings.notifications.sendTest")}
            </span>
          </Button>
        </form>
      </section>
    </div>
  );
}
