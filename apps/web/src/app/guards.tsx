import type { ReactElement } from "react";
import { Navigate, Outlet, useLocation, useParams } from "react-router-dom";
import { ForbiddenPage } from "@/components/state/ForbiddenPage";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { PageLoading } from "@/components/state/PageLoading";
import { useAuth } from "@/features/auth/AuthContext";
import { CompanyProvider } from "@/features/companies/CompanyContext";
import { NoCompanyAccessPage } from "@/features/companies/NoCompanyAccessPage";

export function RequireAuth(): ReactElement {
  const { user, isBooting } = useAuth();
  const location = useLocation();

  if (isBooting) {
    return <PageLoading />;
  }

  if (!user) {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?returnTo=${encodeURIComponent(returnTo)}`} replace />;
  }

  return <Outlet />;
}

export function DefaultCompanyRedirect(): ReactElement {
  const { user } = useAuth();
  const companies = user?.companies ?? [];

  if (companies.length === 0) {
    return <NoCompanyAccessPage />;
  }

  const defaultCompany = companies.find((c) => c.isDefault) ?? companies[0];
  if (!defaultCompany) {
    return <NoCompanyAccessPage />;
  }

  return <Navigate to={`/c/${defaultCompany.code}`} replace />;
}

export function CompanyRouteGuard(): ReactElement {
  const { user } = useAuth();
  const { companyCode } = useParams();
  const memberships = user?.companies ?? [];

  if (memberships.length === 0) {
    return <NoCompanyAccessPage />;
  }

  const matched = memberships.find((c) => c.code === companyCode);
  if (!matched) {
    return <NotFoundPage />;
  }

  return (
    <CompanyProvider company={matched} memberships={memberships}>
      <Outlet />
    </CompanyProvider>
  );
}

export function RequireAdmin(): ReactElement {
  const { user } = useAuth();

  if (!user?.roles.includes("admin")) {
    return <ForbiddenPage />;
  }

  return <Outlet />;
}
