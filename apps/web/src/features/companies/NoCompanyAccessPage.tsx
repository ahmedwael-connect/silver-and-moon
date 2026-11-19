import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthContext";

export function NoCompanyAccessPage(): ReactElement {
  const { t } = useTranslation();
  const { logout } = useAuth();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-2xl font-semibold text-foreground">{t("company.noAccessTitle")}</h1>
      <p className="max-w-md text-sm text-muted-foreground">{t("company.noAccessDescription")}</p>
      <Button
        variant="outline"
        className="mt-2"
        onClick={() => {
          void logout();
        }}
      >
        {t("auth.logout")}
      </Button>
    </main>
  );
}
