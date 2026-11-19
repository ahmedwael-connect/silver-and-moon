import type { ReactElement } from "react";
import { createBrowserRouter, Outlet, type RouteObject } from "react-router-dom";
import { CompanyRouteGuard, DefaultCompanyRedirect, RequireAdmin, RequireAuth } from "@/app/guards";
import { ForbiddenPage } from "@/components/state/ForbiddenPage";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { AuthProvider } from "@/features/auth/AuthContext";
import { AppShell } from "@/features/shell/AppShell";
import { AdminPlaceholderPage } from "@/routes/admin-placeholder";
import { BuilderPlaceholderPage } from "@/routes/builder-placeholder";
import { CompanyHomePage } from "@/routes/company-home";
import { LoginPage } from "@/routes/login";
import { ModelPlaceholderPage } from "@/routes/model-placeholder";

function RootProvidersLayout(): ReactElement {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
}

export const appRoutes: RouteObject[] = [
  {
    element: <RootProvidersLayout />,
    children: [
      { path: "/login", element: <LoginPage /> },
      { path: "/403", element: <ForbiddenPage /> },
      { path: "/404", element: <NotFoundPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: "/", element: <DefaultCompanyRedirect /> },
          {
            path: "/c/:companyCode",
            element: <CompanyRouteGuard />,
            children: [
              {
                element: <AppShell />,
                children: [
                  { index: true, element: <CompanyHomePage /> },
                  { path: "apps/:app/:model", element: <ModelPlaceholderPage /> },
                  { path: "*", element: <NotFoundPage /> },
                ],
              },
            ],
          },
          {
            element: <RequireAdmin />,
            children: [
              { path: "/builder/*", element: <BuilderPlaceholderPage /> },
              { path: "/builder", element: <BuilderPlaceholderPage /> },
              { path: "/admin/*", element: <AdminPlaceholderPage /> },
              { path: "/admin", element: <AdminPlaceholderPage /> },
            ],
          },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];

export function createAppRouter(): ReturnType<typeof createBrowserRouter> {
  return createBrowserRouter(appRoutes);
}
