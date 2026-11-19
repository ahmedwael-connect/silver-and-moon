import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

export function ForbiddenPage(): ReactElement {
  const { t } = useTranslation();

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-2xl font-semibold text-foreground">{t("pages.forbiddenTitle")}</h1>
      <p className="max-w-md text-sm text-muted-foreground">{t("pages.forbiddenDescription")}</p>
      <Button asChild variant="outline" className="mt-2">
        <Link to="/">{t("common.goHome")}</Link>
      </Button>
    </div>
  );
}
