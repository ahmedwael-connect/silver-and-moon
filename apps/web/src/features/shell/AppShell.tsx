import {
  Blocks,
  Bug,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  Settings,
  Shield,
  User,
  X,
} from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useParams } from "react-router-dom";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/features/auth/AuthContext";
import { useDeveloperMode } from "@/features/auth/DeveloperModeContext";
import { ChangePasswordDialog } from "@/features/auth/ChangePasswordDialog";
import { useCatalog } from "@/features/catalog/useCatalog";
import { useCompany } from "@/features/companies/CompanyContext";
import { CompanySwitcher } from "@/features/companies/CompanySwitcher";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { GlobalSearchDialog } from "@/features/search/GlobalSearchDialog";
import { AppIconBadge } from "@/features/shell/AppIconBadge";
import { AppTopBarMenus } from "@/features/shell/AppTopBarMenus";
import { resolveAppIconConfig } from "@/features/shell/circular-launcher-helpers";
import { cn } from "@/lib/utils";
import { pushRecentApp } from "@/lib/workbench-prefs";

export function AppShell(): ReactElement {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const { canUseDevMode, devMode, toggleDevMode } = useDeveloperMode();
  const { company } = useCompany();
  const { app: activeAppApiName } = useParams();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [changePwOpen, setChangePwOpen] = useState(false);

  const catalogQuery = useCatalog(company.code, company.id);
  const isAdmin = user?.roles.includes("admin") ?? false;
  const activeApp = activeAppApiName
    ? catalogQuery.data?.apps.find((a) => a.apiName === activeAppApiName)
    : undefined;

  const dbName = user?.database ?? "default";
  useEffect(() => {
    if (company.code && activeAppApiName) {
      pushRecentApp(company.code, activeAppApiName, dbName);
    }
  }, [company.code, activeAppApiName, dbName]);

  return (
    <div className="flex min-h-screen w-full max-w-full flex-col overflow-x-hidden bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        {t("app.skipToContent")}
      </a>

      <header className="flex h-14 min-w-0 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="shrink-0 md:hidden"
            aria-label={t("app.openMenu")}
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((prev) => !prev)}
          >
            {mobileNavOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </Button>
          <Button
            asChild
            variant="ghost"
            size="icon"
            data-testid="app-launcher-btn"
            aria-label={t("shell.appLauncher")}
          >
            <Link to={`/c/${company.code}`} title={t("shell.appLauncher")}>
              <LayoutGrid className="h-5 w-5" aria-hidden="true" />
            </Link>
          </Button>
          <Link
            to={`/c/${company.code}`}
            className="flex min-w-0 items-center gap-2 truncate text-base font-semibold"
          >
            <img
              src="/brand/silver-moon-mark.png"
              alt=""
              aria-hidden="true"
              data-testid="topbar-brand-mark"
              className="h-7 w-7 shrink-0 object-contain drop-shadow-[0_1px_1.5px_rgba(15,23,42,0.3)] dark:drop-shadow-[0_0_6px_rgba(255,255,255,0.15)]"
            />
            <span dir="ltr" className="truncate">
              {t("brand.name")}
            </span>
          </Link>
          <CompanySwitcher />

          <nav aria-label={t("app.navLabel")} className="hidden items-center gap-1 ps-2 md:flex">
            <NavLink
              to={`/c/${company.code}/dashboards`}
              data-testid="header-dashboards-link"
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground hover:bg-accent",
                )
              }
            >
              <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
              <span>{t("dashboards.navLabel")}</span>
            </NavLink>
            {isAdmin && (
              <>
                <NavLink
                  to="/builder"
                  data-testid="header-builder-link"
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-accent",
                    )
                  }
                >
                  <Blocks className="h-4 w-4" aria-hidden="true" />
                  <span>{t("shell.builder")}</span>
                </NavLink>
                <NavLink
                  to="/settings"
                  data-testid="header-settings-link"
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-accent",
                    )
                  }
                >
                  <Shield className="h-4 w-4" aria-hidden="true" />
                  <span>{t("shell.admin")}</span>
                </NavLink>
              </>
            )}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <GlobalSearchDialog />
          <NotificationBell />
          <ThemeSwitcher />
          <LanguageSwitcher />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${t("auth.userMenu")}: ${user?.displayName ?? user?.email ?? ""}`}
                data-testid="user-menu-trigger"
                className="gap-2"
              >
                <User className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">{user?.displayName ?? user?.email ?? ""}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link to="/account" data-testid="user-menu-account">
                  <Shield className="h-4 w-4" aria-hidden="true" />
                  <span>{t("account.securityTitle")}</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  setChangePwOpen(true);
                }}
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                <span>{t("auth.changePassword")}</span>
              </DropdownMenuItem>
              {canUseDevMode && (
                <DropdownMenuItem
                  data-testid="user-menu-dev-mode-toggle"
                  onSelect={() => {
                    toggleDevMode();
                  }}
                >
                  <Bug className="h-4 w-4" aria-hidden="true" />
                  <span>{devMode ? t("devMode.disable") : t("devMode.enable")}</span>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  void logout();
                }}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>{t("auth.logout")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {activeApp && (
        <nav
          aria-label={t("shell.appSubmenuLabel")}
          data-testid="app-submenu-bar"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2 sm:px-4"
        >
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 pe-2">
              <AppIconBadge
                iconConfig={resolveAppIconConfig(activeApp.apiName, activeApp.iconConfig)}
                size="sm"
              />
              <span className="text-sm font-semibold text-foreground">{activeApp.label}</span>
            </div>
            <AppTopBarMenus app={activeApp} companyCode={company.code} />
          </div>
          {activeApp.hasSettings && (
            <Button
              asChild
              variant="ghost"
              size="sm"
              data-testid="app-settings-gear-btn"
              aria-label={t("appSettings.gearLabel")}
              className="ms-auto shrink-0 gap-1.5"
            >
              <Link
                to={`/c/${company.code}/apps/${activeApp.apiName}/settings`}
                title={t("appSettings.gearLabel")}
              >
                <Settings className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">{t("appSettings.gearLabel")}</span>
              </Link>
            </Button>
          )}
        </nav>
      )}

      {mobileNavOpen && (
        <div className="fixed inset-0 top-14 z-40 flex md:hidden">
          <nav
            aria-label={t("app.navLabel")}
            data-testid="mobile-drawer-nav"
            className="flex h-full w-64 flex-col justify-between overflow-y-auto border-e border-border bg-card p-4 shadow-lg"
          >
            <div className="space-y-2">
              <NavLink
                to={`/c/${company.code}`}
                end
                onClick={() => setMobileNavOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium",
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-accent",
                  )
                }
              >
                <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                <span>{t("shell.appLauncher")}</span>
              </NavLink>
              <NavLink
                to={`/c/${company.code}/dashboards`}
                onClick={() => setMobileNavOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium",
                    isActive
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-accent",
                  )
                }
              >
                <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                <span>{t("dashboards.navLabel")}</span>
              </NavLink>
              {catalogQuery.data?.apps.map((appItem) => (
                <div key={appItem.apiName} className="space-y-1 pt-2">
                  <h2 className="px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {appItem.label}
                  </h2>
                  <ul className="space-y-1">
                    {appItem.models.map((modelItem) => (
                      <li key={modelItem.apiName}>
                        <NavLink
                          to={`/c/${company.code}/apps/${appItem.apiName}/${modelItem.apiName}`}
                          onClick={() => setMobileNavOpen(false)}
                          className={({ isActive }) =>
                            cn(
                              "block rounded-md px-2 py-1.5 text-sm",
                              isActive
                                ? "bg-primary text-primary-foreground"
                                : "text-foreground hover:bg-accent",
                            )
                          }
                        >
                          {modelItem.label}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            {isAdmin && (
              <div className="space-y-1 border-t border-border pt-4">
                <NavLink
                  to="/builder"
                  onClick={() => setMobileNavOpen(false)}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-accent"
                >
                  <Blocks className="h-4 w-4" aria-hidden="true" />
                  <span>{t("shell.builder")}</span>
                </NavLink>
                <NavLink
                  to="/settings"
                  onClick={() => setMobileNavOpen(false)}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-accent"
                >
                  <Shield className="h-4 w-4" aria-hidden="true" />
                  <span>{t("shell.admin")}</span>
                </NavLink>
              </div>
            )}
          </nav>
          <div
            className="flex-1 bg-black/30"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      <main id="main-content" className="min-w-0 flex-1 overflow-x-hidden p-4 sm:p-6">
        <Outlet />
      </main>

      <ChangePasswordDialog open={changePwOpen} onOpenChange={setChangePwOpen} />
    </div>
  );
}
