import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCompany } from "@/features/companies/CompanyContext";

export function CompanyHomePage(): ReactElement {
  const { t } = useTranslation();
  const { company } = useCompany();

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("company.homeTitle", { company: company.name })}</CardTitle>
        <CardDescription>{t("company.homeDescription")}</CardDescription>
      </CardHeader>
    </Card>
  );
}
