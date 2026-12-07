import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCompany } from "@/features/companies/CompanyContext";
import { CircularAppLauncher } from "@/features/shell/CircularAppLauncher";

export function CompanyHomePage(): ReactElement {
  const { t } = useTranslation();
  const { company } = useCompany();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card>
        <CardHeader className="text-center">
          <CardTitle>{t("company.homeTitle", { company: company.name })}</CardTitle>
          <CardDescription>{t("company.homeDescription")}</CardDescription>
        </CardHeader>
      </Card>
      <CircularAppLauncher />
    </div>
  );
}
