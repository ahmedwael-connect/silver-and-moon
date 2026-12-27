import type { ReactElement } from "react";
import { Navigate, useParams } from "react-router-dom";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { useCompany } from "@/features/companies/CompanyContext";
import { resolveAppLandingPath } from "@/features/shell/circular-launcher-helpers";
import { useCatalog } from "@/features/catalog/useCatalog";

export function AppLandingRedirect(): ReactElement {
  const { company } = useCompany();
  const { app = "" } = useParams();
  const { data: catalog, isPending } = useCatalog(company.code, company.id);

  if (isPending) {
    return <div className="p-6" data-testid="app-landing-loading" />;
  }

  const foundApp = catalog?.apps.find((a) => a.apiName === app);
  if (!foundApp) {
    return <NotFoundPage />;
  }

  return <Navigate to={resolveAppLandingPath(company.code, foundApp)} replace />;
}
