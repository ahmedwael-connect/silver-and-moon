import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { ErrorState } from "@/components/state/ErrorState";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCatalog } from "@/features/catalog/useCatalog";
import { useCompany } from "@/features/companies/CompanyContext";

export function ModelPlaceholderPage(): ReactElement {
  const { t } = useTranslation();
  const { app: appApiName, model: modelApiName } = useParams();
  const { company } = useCompany();
  const catalogQuery = useCatalog(company.code, company.id);

  if (catalogQuery.isPending) {
    return <PageLoading />;
  }

  if (catalogQuery.isError) {
    return <ErrorState error={catalogQuery.error} onRetry={() => void catalogQuery.refetch()} />;
  }

  const foundApp = catalogQuery.data?.apps.find((a) => a.apiName === appApiName);
  const foundModel = foundApp?.models.find((m) => m.apiName === modelApiName);

  if (!foundModel) {
    return <NotFoundPage />;
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{foundModel.label}</CardTitle>
          <Badge variant="outline">{t("shell.scopeLabel", { scope: foundModel.scope })}</Badge>
        </div>
        <CardDescription>{t("shell.modelPlaceholderDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-muted-foreground">
            {t("shell.permissionsLabel")}
          </span>
          {foundModel.permissions.read && <Badge>{t("shell.permRead")}</Badge>}
          {foundModel.permissions.create && <Badge>{t("shell.permCreate")}</Badge>}
          {foundModel.permissions.update && <Badge>{t("shell.permUpdate")}</Badge>}
          {foundModel.permissions.delete && <Badge>{t("shell.permDelete")}</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">
          {t("shell.fieldsCount", { count: foundModel.fields.length })}
        </p>
      </CardContent>
    </Card>
  );
}
