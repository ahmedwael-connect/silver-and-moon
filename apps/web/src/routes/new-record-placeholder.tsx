import { ArrowLeft } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { ForbiddenPage } from "@/components/state/ForbiddenPage";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { PageLoading } from "@/components/state/PageLoading";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCatalog } from "@/features/catalog/useCatalog";
import { useCompany } from "@/features/companies/CompanyContext";

export function NewRecordPlaceholderPage(): ReactElement {
  const { t } = useTranslation();
  const { app: appApiName, model: modelApiName } = useParams();
  const { company } = useCompany();
  const catalogQuery = useCatalog(company.code, company.id);

  if (catalogQuery.isPending) {
    return <PageLoading />;
  }

  const foundApp = catalogQuery.data?.apps.find((a) => a.apiName === appApiName);
  const foundModel = foundApp?.models.find((m) => m.apiName === modelApiName);

  if (!foundModel) {
    return <NotFoundPage />;
  }

  if (!foundModel.permissions.create) {
    return <ForbiddenPage />;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("list.newPlaceholderTitle", { model: foundModel.label })}</CardTitle>
        <CardDescription>{t("list.newPlaceholderDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline" size="sm">
          <Link to={`/c/${company.code}/apps/${appApiName}/${modelApiName}`}>
            <ArrowLeft className="me-1.5 h-4 w-4" aria-hidden="true" />
            <span>{t("list.backToList")}</span>
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
