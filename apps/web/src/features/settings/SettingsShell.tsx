import {
  ArrowLeft,
  Bell,
  Building2,
  Coins,
  History,
  KeyRound,
  LayoutGrid,
  ListChecks,
  LogOut,
  Menu,
  Plug,
  Shield,
  ShieldAlert,
  User,
  Users,
  X,
} from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet } from "react-router-dom";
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
import { cn } from "@/lib/utils";

export function SettingsShell(): ReactElement {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [changePwOpen, setChangePwOpen] = useState(false);

  const navLinkClass = ({ isActive }: { isActive: boolean }): string =>
    cn(
      "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
      isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
    );

  const navContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto p-4">
      <nav aria-label={t("settings.navLabel")} className="space-y-1">
        <NavLink
          to="/settings"
          end
          onClick={() => setMobileNavOpen(false)}
          className={navLinkClass}
        >
          <LayoutGrid className="h-4 w-4" aria-hidden="true" />
          <span>{t("settings.nav.overview")}</span>
        </NavLink>
        <NavLink
          to="/settings/users"
          onClick={() => setMobileNavOpen(false)}
          className={navLinkClass}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          <span>{t("settings.nav.users")}</span>
        </NavLink>
        <NavLink
          to="/settings/companies"
          onClick={() => setMobileNavOpen(false)}
          className={navLinkClass}
        >
          <Building2 className="h-4 w-4" aria-hidden="true" />
          <span>{t("settings.nav.companies")}</span>
        </NavLink>
        <NavLink
          to="/settings/currencies"
          onClick={() => setMobileNavOpen(false)}
          className={navLinkClass}
        >
          <Coins className="h-4 w-4" aria-hidden="true" />
          <span>{t("settings.nav.currencies")}</span>
        </NavLink>
        <NavLink
          to="/settings/roles"
          onClick={() => setMobileNavOpen(false)}
          className={navLinkClass}
        >
          <Shield className="h-4 w-4" aria-hidden="true" />
          <span>{t("settings.nav.roles")}</span>
        </NavLink>
        <NavLink
          to="/settings/change-log"
          onClick={() => setMobileNavOpen(false)}
          className={navLinkClass}
        >
          <History className="h-4 w-4" aria-hidden="true" />
          <span>{t("settings.nav.changeLog")}</span>
        </NavLink>
        <NavLink
          to="/settings/security-log"
          onClick={() => setMobileNavOpen(false)}
          className={navLinkClass}
        >
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <span>{t("settings.nav.securityLog")}</span>
        </NavLink>
        <NavLink
          to="/settings/jobs"
          onClick={() => setMobileNavOpen(false)}
          className={navLinkClass}
        >
          <ListChecks className="h-4 w-4" aria-hidden="true" />
          <span>{t("settings.nav.jobs")}</span>
        </NavLink>
        <NavLink
          to="/settings/notifications"
          onClick={() => setMobileNavOpen(false)}
          className={navLinkClass}
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          <span>{t("settings.nav.notifications")}</span>
        </NavLink>
        <NavLink
          to="/settings/integrations"
          onClick={() => setMobileNavOpen(false)}
          className={navLinkClass}
        >
          <Plug className="h-4 w-4" aria-hidden="true" />
          <span>{t("settings.nav.integrations")}</span>
        </NavLink>
      </nav>

      <div className="border-t border-border pt-4">
        <Link
          to="/"
          onClick={() => setMobileNavOpen(false)}
          className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-accent"
        >
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          <span>{t("settings.backToWorkspace")}</span>
        </Link>
      </div>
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

      <header className="sticky top-0 z-30 flex h-14 min-w-0 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0 md:hidden"
            aria-label={mobileNavOpen ? t("common.close") : t("app.openMenu")}
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((prev) => !prev)}
          >
            {mobileNavOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </Button>
          <Link to="/settings" className="flex min-w-0 items-center gap-2 text-base font-semibold">
            <span dir="ltr" className="truncate">
              {t("brand.name")}
            </span>
            <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {t("settings.title")}
            </span>
          </Link>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <ThemeSwitcher />
          <LanguageSwitcher />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" data-testid="user-menu-trigger">
                <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="max-w-[88px] truncate sm:max-w-[160px]">
                  {user?.displayName ?? user?.email}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link to="/account" data-testid="user-menu-account">
                  <Shield className="me-2 h-4 w-4" aria-hidden="true" />
                  <span>{t("account.securityTitle")}</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setChangePwOpen(true)}>
                <KeyRound className="me-2 h-4 w-4" aria-hidden="true" />
                <span>{t("auth.changePassword")}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  void logout();
                }}
              >
                <LogOut className="me-2 h-4 w-4" aria-hidden="true" />
                <span>{t("auth.logout")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="flex w-full min-w-0 flex-1">
        <aside className="hidden w-64 shrink-0 border-e border-border bg-card md:block">
          {navContent}
        </aside>

        {mobileNavOpen && (
          <div className="fixed inset-0 top-14 z-40 flex md:hidden">
            <div
              className="fixed inset-0 top-14 bg-black/40"
              onClick={() => setMobileNavOpen(false)}
              aria-hidden="true"
            />
            <aside
              data-testid="mobile-settings-nav"
              className="relative z-10 w-64 border-e border-border bg-card"
            >
              {navContent}
            </aside>
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className="w-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto p-4 md:p-6"
        >
          <Outlet />
        </main>
      </div>

      <ChangePasswordDialog open={changePwOpen} onOpenChange={setChangePwOpen} />
    </div>
  );
}
