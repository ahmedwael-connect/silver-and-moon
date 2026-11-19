import { AlertCircle } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";

export interface ErrorStateProps {
  error?: unknown;
  title?: string;
  onRetry?: () => void;
}

export function ErrorState({ error, title, onRetry }: ErrorStateProps): ReactElement {
  const { t } = useTranslation();
  const message = error !== undefined ? getErrorMessage(t, error) : t("errors.UNKNOWN");

  return (
    <div
      role="alert"
      className="flex min-h-[14rem] flex-col items-center justify-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-8 text-center"
    >
      <AlertCircle className="h-6 w-6 text-destructive" aria-hidden="true" />
      <h2 className="text-base font-semibold text-foreground">{title ?? t("common.errorTitle")}</h2>
      <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      )}
    </div>
  );
}
