import type { AppMenuTreeNodeDto, CatalogApp } from "@erp/shared";
import { ChevronDown, Code2, ExternalLink, Folder, LayoutDashboard } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export function resolveMenuLabel(
  node: Pick<AppMenuTreeNodeDto, "label" | "labelAr">,
  language: string,
): string {
  if (language.startsWith("ar") && node.labelAr && node.labelAr.trim().length > 0) {
    return node.labelAr;
  }
  return node.label;
}

export function resolveMenuHref(
  node: Pick<AppMenuTreeNodeDto, "kind" | "modelApiName" | "dashboardId" | "targetUrl">,
  companyCode: string,
  appApiName: string,
): { href: string; external: boolean } | null {
  if (node.kind === "model" && node.modelApiName) {
    return {
      href: `/c/${companyCode}/apps/${appApiName}/${node.modelApiName}`,
      external: false,
    };
  }
  if (node.kind === "dashboard" && node.dashboardId) {
    return {
      href: `/c/${companyCode}/dashboards?id=${encodeURIComponent(node.dashboardId)}`,
      external: false,
    };
  }
  if (node.kind === "link" && node.targetUrl) {
    const trimmed = node.targetUrl.trim();
    const external = trimmed.startsWith("http://") || trimmed.startsWith("https://");
    return { href: trimmed, external };
  }
  return null;
}

interface MenuDropdownItemsProps {
  nodes: readonly AppMenuTreeNodeDto[];
  companyCode: string;
  appApiName: string;
  language: string;
}

function MenuDropdownItems({
  nodes,
  companyCode,
  appApiName,
  language,
}: MenuDropdownItemsProps): ReactElement {
  return (
    <>
      {nodes.map((node) => {
        const label = resolveMenuLabel(node, language);
        if (node.kind === "folder") {
          return (
            <DropdownMenuSub key={node.id}>
              <DropdownMenuSubTrigger data-testid={`app-menu-node-${node.id}`}>
                {label}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <MenuDropdownItems
                  nodes={node.children}
                  companyCode={companyCode}
                  appApiName={appApiName}
                  language={language}
                />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          );
        }

        const resolved = resolveMenuHref(node, companyCode, appApiName);
        if (!resolved) {
          return null;
        }

        if (resolved.external) {
          return (
            <DropdownMenuItem key={node.id} asChild>
              <a
                href={resolved.href}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`app-menu-node-${node.id}`}
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </a>
            </DropdownMenuItem>
          );
        }

        return (
          <DropdownMenuItem key={node.id} asChild>
            <Link to={resolved.href} data-testid={`app-menu-node-${node.id}`}>
              {node.kind === "dashboard" && (
                <LayoutDashboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{label}</span>
            </Link>
          </DropdownMenuItem>
        );
      })}
    </>
  );
}

export interface AppTopBarMenusProps {
  app: CatalogApp;
  companyCode: string;
}

export function AppTopBarMenus({ app, companyCode }: AppTopBarMenusProps): ReactElement {
  const { t, i18n } = useTranslation();
  const language = i18n.language ?? "en";

  const pinnedDashboardTab = app.defaultDashboardId ? (
    <NavLink
      to={`/c/${encodeURIComponent(companyCode)}/apps/${encodeURIComponent(app.apiName)}/dashboard`}
      data-testid="submenu-app-dashboard"
      className={({ isActive }) =>
        cn(
          "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
        )
      }
    >
      <LayoutDashboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{t("dashboards.appDashboard.tabLabel")}</span>
    </NavLink>
  ) : null;

  const customViewTabs = (app.customViews ?? []).map((cv) => (
    <NavLink
      key={cv.apiName}
      to={`/c/${encodeURIComponent(companyCode)}/apps/${encodeURIComponent(app.apiName)}/views/${encodeURIComponent(cv.apiName)}`}
      data-testid={`submenu-custom-view-${cv.apiName}`}
      className={({ isActive }) =>
        cn(
          "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
        )
      }
    >
      <Code2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{cv.label}</span>
    </NavLink>
  ));

  if (!app.menus || app.menus.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-1" data-testid="app-flat-menus">
        {pinnedDashboardTab}
        {app.models.map((modelItem) => (
          <NavLink
            key={modelItem.apiName}
            to={`/c/${companyCode}/apps/${app.apiName}/${modelItem.apiName}`}
            data-testid={`submenu-model-${modelItem.apiName}`}
            className={({ isActive }) =>
              cn(
                "rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
              )
            }
          >
            {modelItem.label}
          </NavLink>
        ))}
        {customViewTabs}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1" data-testid="app-nested-menus">
      {pinnedDashboardTab}
      {app.menus.map((node) => {
        const label = resolveMenuLabel(node, language);
        if (node.kind === "folder") {
          return (
            <DropdownMenu key={node.id}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid={`app-menu-folder-${node.id}`}
                  className="gap-1.5 px-3 py-1.5 text-sm font-medium"
                >
                  <Folder className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <MenuDropdownItems
                  nodes={node.children}
                  companyCode={companyCode}
                  appApiName={app.apiName}
                  language={language}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          );
        }

        const resolved = resolveMenuHref(node, companyCode, app.apiName);
        if (!resolved) {
          return null;
        }

        if (resolved.external) {
          return (
            <a
              key={node.id}
              href={resolved.href}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={`app-menu-node-${node.id}`}
              className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>{label}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
          );
        }

        return (
          <NavLink
            key={node.id}
            to={resolved.href}
            data-testid={
              node.kind === "model" && node.modelApiName
                ? `submenu-model-${node.modelApiName}`
                : `app-menu-node-${node.id}`
            }
            className={({ isActive }) =>
              cn(
                "rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-accent",
              )
            }
          >
            {label}
          </NavLink>
        );
      })}
      {customViewTabs}
    </div>
  );
}
