import { Inbox } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { useTranslation } from "react-i18next";

export interface EmptyStateProps {
  title?: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}

export function EmptyState({ title, description, action, icon }: EmptyStateProps): ReactElement {
  const { t } = useTranslation();

  return (
    <div
      data-testid="empty-state"
      className="flex min-h-[15rem] flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/70 px-8 py-10 text-center"
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
        {icon ?? <Inbox className="h-6 w-6" aria-hidden="true" />}
      </div>
      <h2 className="text-base font-semibold text-foreground">{title ?? t("common.emptyTitle")}</h2>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">
        {description ?? t("common.emptyDescription")}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
