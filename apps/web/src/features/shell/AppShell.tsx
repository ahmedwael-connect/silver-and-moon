import { Blocks, KeyRound, LayoutDashboard, LogOut, Menu, Shield, User, X } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet } from "react-router-dom";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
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
import { ChangePasswordDialog } from "@/features/auth/ChangePasswordDialog";
import { useCatalog } from "@/features/catalog/useCatalog";
import { useCompany } from "@/features/companies/CompanyContext";
import { CompanySwitcher } from "@/features/companies/CompanySwitcher";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { GlobalSearchDialog } from "@/features/search/GlobalSearchDialog";
import { cn } from "@/lib/utils";

export function AppShell(): ReactElement {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const { company } = useCompany();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [changePwOpen, setChangePwOpen] = useState(false);

  const catalogQuery = useCatalog(company.code, company.id);
  const isAdmin = user?.roles.includes("admin") ?? false;

  const navContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto p-4">
      <div className="space-y-6">
        <div>
          <NavLink
            to={`/c/${company.code}/dashboards`}
            onClick={() => setMobileNavOpen(false)}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
                isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
              )
            }
          >
            <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
            <span>{t("dashboards.navLabel")}</span>
          </NavLink>
        </div>
        {catalogQuery.isPending && <PageLoading />}
        {catalogQuery.isError && (
          <ErrorState error={catalogQuery.error} onRetry={() => void catalogQuery.refetch()} />
        )}
        {catalogQuery.data && catalogQuery.data.apps.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("shell.noApps")}</p>
        )}
        {catalogQuery.data?.apps.map((appItem) => (
          <div key={appItem.apiName} className="space-y-1">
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
                        "block rounded-md px-2 py-1.5 text-sm transition-colors",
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
    </div>
  );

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
          <Link to={`/c/${company.code}`} className="min-w-0 truncate text-base font-semibold">
            <span dir="ltr">{t("brand.name")}</span>
          </Link>
          <CompanySwitcher />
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

      <div className="relative flex flex-1">
        <nav
          aria-label={t("app.navLabel")}
          className="hidden w-64 shrink-0 border-e border-border bg-card md:block"
        >
          {navContent}
        </nav>

        {mobileNavOpen && (
          <div className="fixed inset-0 top-14 z-40 flex md:hidden">
            <nav
              aria-label={t("app.navLabel")}
              data-testid="mobile-drawer-nav"
              className="h-full w-64 overflow-y-auto border-e border-border bg-card shadow-lg"
            >
              {navContent}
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
      </div>

      <ChangePasswordDialog open={changePwOpen} onOpenChange={setChangePwOpen} />
    </div>
  );
}
