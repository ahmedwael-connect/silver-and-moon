import type { ReactElement } from "react";
import { createBrowserRouter, Outlet, type RouteObject } from "react-router-dom";
import { CompanyRouteGuard, DefaultCompanyRedirect, RequireAdmin, RequireAuth } from "@/app/guards";
import { ForbiddenPage } from "@/components/state/ForbiddenPage";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { AuthProvider } from "@/features/auth/AuthContext";
import { DeveloperModeProvider } from "@/features/auth/DeveloperModeContext";
import { BuilderShell } from "@/features/builder/BuilderShell";
import { UnsavedChangesProvider } from "@/features/records/UnsavedChangesContext";
import { SettingsShell } from "@/features/settings/SettingsShell";
import { AppShell } from "@/features/shell/AppShell";
import { BuilderAppsPage } from "@/routes/builder-apps";
import { BuilderCustomViewEditorPage } from "@/routes/builder-custom-view-editor";
import { BuilderGalleryPage } from "@/routes/builder-gallery";
import { BuilderDashboardEditorPage } from "@/routes/builder-dashboard-editor";
import { BuilderDashboardsPage } from "@/routes/builder-dashboards";
import { BuilderModelDetailPage } from "@/routes/builder-model-detail";
import { BuilderModelsPage } from "@/routes/builder-models";
import { BuilderPackagesPage } from "@/routes/builder-packages";
import { CreateModelWizardPage } from "@/routes/builder-new-model";
import { BuilderScriptEditorPage } from "@/routes/builder-script-editor";
import { BuilderSchedulesPage } from "@/routes/builder-schedules";
import { BuilderScriptsPage } from "@/routes/builder-scripts";
import { BuilderSequencesPage } from "@/routes/builder-sequences";
import { BuilderWizardEditorPage } from "@/routes/builder-wizard-editor";
import { BuilderWizardsPage } from "@/routes/builder-wizards";
import { CompanyDashboardsPage } from "@/routes/company-dashboards";
import { CompanyHomePage } from "@/routes/company-home";
import { AccountSecurityPage } from "@/routes/account-security";
import { AppDashboardPage } from "@/routes/app-dashboard";
import { AppLandingRedirect } from "@/routes/app-landing";
import { AppSettingsPage } from "@/routes/app-settings";
import { CustomViewPage } from "@/routes/custom-view";
import { DbManagerPage } from "@/routes/db-manager";
import { LoginPage } from "@/routes/login";
import { PortalDocumentPage } from "@/routes/portal-document";
import { RecordFormPage } from "@/routes/record-form";
import { RecordListPage } from "@/routes/record-list";
import { SettingsChangeLogPage } from "@/routes/settings-change-log";
import { SettingsCompaniesPage } from "@/routes/settings-companies";
import { SettingsCurrenciesPage } from "@/routes/settings-currencies";
import { SettingsHomePage } from "@/routes/settings-home";
import { SettingsIntegrationsPage } from "@/routes/settings-integrations";
import { SettingsJobsPage } from "@/routes/settings-jobs";
import { SettingsNotificationsPage } from "@/routes/settings-notifications";
import { SettingsRolesPage } from "@/routes/settings-roles";
import { SettingsSecurityLogPage } from "@/routes/settings-security-log";
import { SettingsUserDetailPage } from "@/routes/settings-user-detail";
import { SettingsUsersPage } from "@/routes/settings-users";

function RootProvidersLayout(): ReactElement {
  return (
    <UnsavedChangesProvider>
      <AuthProvider>
        <DeveloperModeProvider>
          <Outlet />
        </DeveloperModeProvider>
      </AuthProvider>
    </UnsavedChangesProvider>
  );
}

export const BROWSER_ROUTE_PREFIXES = [
  "/login",
  "/portal",
  "/db",
  "/account",
  "/c",
  "/builder",
  "/settings",
  "/403",
  "/404",
] as const;

export const appRoutes: RouteObject[] = [
  { path: "/portal/:token", element: <PortalDocumentPage /> },
  {
    element: <RootProvidersLayout />,
    children: [
      { path: "/login", element: <LoginPage /> },
      { path: "/db/manager", element: <DbManagerPage /> },
      { path: "/403", element: <ForbiddenPage /> },
      { path: "/404", element: <NotFoundPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: "/", element: <DefaultCompanyRedirect /> },
          { path: "/account", element: <AccountSecurityPage /> },
          {
            path: "/c/:companyCode",
            element: <CompanyRouteGuard />,
            children: [
              {
                element: <AppShell />,
                children: [
                  { index: true, element: <CompanyHomePage /> },
                  { path: "dashboards", element: <CompanyDashboardsPage /> },
                  { path: "apps/:app", element: <AppLandingRedirect /> },
                  { path: "apps/:app/dashboard", element: <AppDashboardPage /> },
                  { path: "apps/:app/views/:viewName", element: <CustomViewPage /> },
                  { path: "apps/:app/settings", element: <AppSettingsPage /> },
                  { path: "app/:app/settings", element: <AppSettingsPage /> },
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
              {
                path: "/builder",
                element: <BuilderShell />,
                children: [
                  { index: true, element: <BuilderAppsPage /> },
                  { path: "scripts", element: <BuilderScriptsPage /> },
                  { path: "scripts/:scriptId", element: <BuilderScriptEditorPage /> },
                  { path: "wizards", element: <BuilderWizardsPage /> },
                  { path: "wizards/:wizardId", element: <BuilderWizardEditorPage /> },
                  { path: "sequences", element: <BuilderSequencesPage /> },
                  { path: "schedules", element: <BuilderSchedulesPage /> },
                  { path: "dashboards", element: <BuilderDashboardsPage /> },
                  { path: "dashboards/:dashboardId", element: <BuilderDashboardEditorPage /> },
                  { path: "custom-views/:viewId", element: <BuilderCustomViewEditorPage /> },
                  { path: "packages", element: <BuilderPackagesPage /> },
                  { path: "gallery", element: <BuilderGalleryPage /> },
                  { path: "apps/:app", element: <BuilderModelsPage /> },
                  { path: "apps/:app/new-model", element: <CreateModelWizardPage /> },
                  { path: "apps/:app/models/:model", element: <BuilderModelDetailPage /> },
                  { path: "*", element: <NotFoundPage /> },
                ],
              },
              {
                path: "/settings",
                element: <SettingsShell />,
                children: [
                  { index: true, element: <SettingsHomePage /> },
                  { path: "users", element: <SettingsUsersPage /> },
                  { path: "users/:id", element: <SettingsUserDetailPage /> },
                  { path: "companies", element: <SettingsCompaniesPage /> },
                  { path: "currencies", element: <SettingsCurrenciesPage /> },
                  { path: "roles", element: <SettingsRolesPage /> },
                  { path: "change-log", element: <SettingsChangeLogPage /> },
                  { path: "security-log", element: <SettingsSecurityLogPage /> },
                  { path: "jobs", element: <SettingsJobsPage /> },
                  { path: "notifications", element: <SettingsNotificationsPage /> },
                  { path: "integrations", element: <SettingsIntegrationsPage /> },
                  { path: "*", element: <NotFoundPage /> },
                ],
              },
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
