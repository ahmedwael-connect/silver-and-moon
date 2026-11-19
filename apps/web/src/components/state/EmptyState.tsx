import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";

export interface EmptyStateProps {
  title?: string;
  description?: string;
}

export function EmptyState({ title, description }: EmptyStateProps): ReactElement {
  const { t } = useTranslation();

  return (
    <div className="flex min-h-[14rem] flex-col items-center justify-center rounded-lg border border-dashed border-border p-8 text-center">
      <h2 className="text-base font-semibold text-foreground">{title ?? t("common.emptyTitle")}</h2>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">
        {description ?? t("common.emptyDescription")}
      </p>
    </div>
  );
}
