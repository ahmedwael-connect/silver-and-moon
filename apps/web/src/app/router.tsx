import type { ReactElement } from "react";
import { createBrowserRouter, Outlet, type RouteObject } from "react-router-dom";
import { CompanyRouteGuard, DefaultCompanyRedirect, RequireAdmin, RequireAuth } from "@/app/guards";
import { ForbiddenPage } from "@/components/state/ForbiddenPage";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { AuthProvider } from "@/features/auth/AuthContext";
import { UnsavedChangesProvider } from "@/features/records/UnsavedChangesContext";
import { AppShell } from "@/features/shell/AppShell";
import { AdminPlaceholderPage } from "@/routes/admin-placeholder";
import { BuilderPlaceholderPage } from "@/routes/builder-placeholder";
import { CompanyHomePage } from "@/routes/company-home";
import { LoginPage } from "@/routes/login";
import { RecordFormPage } from "@/routes/record-form";
import { RecordListPage } from "@/routes/record-list";

function RootProvidersLayout(): ReactElement {
  return (
    <UnsavedChangesProvider>
      <AuthProvider>
        <Outlet />
      </AuthProvider>
    </UnsavedChangesProvider>
  );
}

export const BROWSER_ROUTE_PREFIXES = [
  "/login",
  "/c",
  "/builder",
  "/settings",
  "/403",
  "/404",
] as const;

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
                  { path: "apps/:app/:model", element: <RecordListPage /> },
                  { path: "apps/:app/:model/new", element: <RecordFormPage /> },
                  { path: "apps/:app/:model/:id", element: <RecordFormPage /> },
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
              { path: "/settings/*", element: <AdminPlaceholderPage /> },
              { path: "/settings", element: <AdminPlaceholderPage /> },
            ],
          },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];

export function collectBrowserTopLevelPrefixes(routes: RouteObject[] = appRoutes): Set<string> {
  const prefixes = new Set<string>();
  function visit(nodes: RouteObject[], parentHasPrefix: boolean): void {
    for (const node of nodes) {
      let hasTopPrefix = parentHasPrefix;
      if (!parentHasPrefix && typeof node.path === "string" && node.path.startsWith("/")) {
        const firstSegment = node.path.split("/").filter(Boolean)[0];
        if (firstSegment && firstSegment !== "*") {
          prefixes.add(`/${firstSegment}`);
          hasTopPrefix = true;
        }
      }
      if (node.children) {
        visit(node.children, hasTopPrefix);
      }
    }
  }
  visit(routes, false);
  return prefixes;
}

export function createAppRouter(): ReturnType<typeof createBrowserRouter> {
  return createBrowserRouter(appRoutes);
}
