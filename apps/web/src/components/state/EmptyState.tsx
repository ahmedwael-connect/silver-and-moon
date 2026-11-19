import type { ReactElement, ReactNode } from "react";
import { useTranslation } from "react-i18next";

export interface EmptyStateProps {
  title?: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps): ReactElement {
  const { t } = useTranslation();

  return (
    <div className="flex min-h-[14rem] flex-col items-center justify-center rounded-lg border border-dashed border-border p-8 text-center">
      <h2 className="text-base font-semibold text-foreground">{title ?? t("common.emptyTitle")}</h2>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">
        {description ?? t("common.emptyDescription")}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
