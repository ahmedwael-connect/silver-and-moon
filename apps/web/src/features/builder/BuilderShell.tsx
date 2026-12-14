import {
  ArrowLeft,
  Blocks,
  Clock,
  Code2,
  Hash,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Shield,
  Store,
  User,
  Wand2,
  X,
} from "lucide-react";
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
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { cn } from "@/lib/utils";

export function BuilderShell(): ReactElement {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const overviewQuery = useMetaOverview();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [changePwOpen, setChangePwOpen] = useState(false);

  const navContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto p-4">
      <div className="space-y-4">
        <NavLink
          to="/builder"
          end
          onClick={() => setMobileNavOpen(false)}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
              isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
            )
          }
        >
          <Blocks className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.apps.heading")}</span>
        </NavLink>

        <NavLink
          to="/builder/scripts"
          onClick={() => setMobileNavOpen(false)}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
              isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
            )
          }
        >
          <Code2 className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.scripts.navLabel")}</span>
        </NavLink>

        <NavLink
          to="/builder/wizards"
          onClick={() => setMobileNavOpen(false)}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
              isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
            )
          }
        >
          <Wand2 className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.wizards.navLabel")}</span>
        </NavLink>

        <NavLink
          to="/builder/sequences"
          onClick={() => setMobileNavOpen(false)}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
              isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
            )
          }
        >
          <Hash className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.sequences.navLabel")}</span>
        </NavLink>

        <NavLink
          to="/builder/schedules"
          onClick={() => setMobileNavOpen(false)}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium transition-colors",
              isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
            )
          }
        >
          <Clock className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.schedules.navLabel")}</span>
        </NavLink>

        <NavLink
          to="/builder/dashboards"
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

        <NavLink
          to="/builder/packages"
          onClick={() => setMobileNavOpen(false)}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium",
              isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
            )
          }
        >
          <Package className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.packages.navLabel")}</span>
        </NavLink>

        <NavLink
          to="/builder/gallery"
          onClick={() => setMobileNavOpen(false)}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium",
              isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
            )
          }
        >
          <Store className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.gallery.navLabel")}</span>
        </NavLink>

        {overviewQuery.isPending && <PageLoading />}
        {overviewQuery.isError && (
          <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />
        )}
        {overviewQuery.data && (
          <ul className="space-y-1">
            {overviewQuery.data.apps.map((appItem) => (
              <li key={appItem.id}>
                <NavLink
                  to={`/builder/apps/${appItem.apiName}`}
                  onClick={() => setMobileNavOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center justify-between rounded-md px-2 py-1.5 text-sm transition-colors",
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-accent",
                    )
                  }
                >
                  <span className="truncate">{appItem.label}</span>
                  <span className="ms-2 text-xs opacity-75">{appItem.models.length}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-border pt-4">
        <Link
          to="/"
          onClick={() => setMobileNavOpen(false)}
          className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-accent"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.backToApp")}</span>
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
            aria-label={mobileNavOpen ? t("shell.closeNav") : t("shell.openNav")}
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((prev) => !prev)}
          >
            {mobileNavOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </Button>
          <Link to="/builder" className="flex min-w-0 items-center gap-2 text-base font-semibold">
            <span dir="ltr" className="truncate">
              {t("brand.name")}
            </span>
            <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {t("builder.title")}
            </span>
          </Link>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <ThemeSwitcher />
          <LanguageSwitcher />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" data-testid="user-menu-trigger">
                <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="max-w-[72px] truncate sm:max-w-[160px]">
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

      <div className="flex min-w-0 flex-1">
        <aside
          aria-label={t("builder.navAria")}
          className="hidden w-64 shrink-0 border-e border-border bg-card md:block"
        >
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
              aria-label={t("builder.navAria")}
              data-testid="mobile-builder-nav"
              className="relative z-10 w-64 border-e border-border bg-card"
            >
              {navContent}
            </aside>
          </div>
        )}

        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto p-6">
          <Outlet />
        </main>
      </div>

      <ChangePasswordDialog open={changePwOpen} onOpenChange={setChangePwOpen} />
    </div>
  );
}
