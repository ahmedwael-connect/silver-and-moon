import fs from "node:fs";
import path from "node:path";
import type { CatalogApp } from "@erp/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppLaunchpadOverlay } from "@/features/shell/AppLaunchpadOverlay";
import { LunarBottomDock } from "@/features/shell/LunarBottomDock";
import { LunarDesktopLauncher } from "@/features/shell/LunarDesktopLauncher";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import {
  getRecentUnpinnedApps,
  loadPinnedAppOverrides,
  loadRecentApps,
  pushRecentApp,
  resolvePinnedApps,
  togglePinnedApp,
} from "@/lib/workbench-prefs";

function makeApp(apiName: string, label: string, pinned?: boolean): CatalogApp {
  return {
    apiName,
    label,
    hasSettings: false,
    menus: [],
    iconConfig:
      pinned !== undefined
        ? {
            kind: "preset",
            icon: "AppWindow",
            color: "#ffffff",
            bgColor: "#0f172a",
            pinned,
          }
        : null,
    models: [
      {
        apiName: "item",
        label: "Item",
        scope: "company",
        revision: 1,
        permissions: { read: true, create: true, update: true, delete: true },
        fields: [],
      },
    ],
  };
}

function flattenKeysWithPlaceholders(
  obj: Record<string, unknown>,
  prefix = "",
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const [key, val] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof val === "string") {
      const matches = Array.from(val.matchAll(/\{\{(\w+)\}\}/g))
        .map((m) => m[1] ?? "")
        .sort();
      result.set(fullKey, matches);
    } else if (typeof val === "object" && val !== null && !Array.isArray(val)) {
      for (const [k, v] of flattenKeysWithPlaceholders(val as Record<string, unknown>, fullKey)) {
        result.set(k, v);
      }
    }
  }
  return result;
}

describe("M40 Brushed-Silver Brand Logo & Lunar OS Dock Gate Tests (V221-V224)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("V221: Hybrid pin resolution and getRecentUnpinnedApps respect overrides, admin defaults, and max=4", () => {
    const apps = [
      makeApp("crm", "CRM"),
      makeApp("sales", "Sales"),
      makeApp("inventory", "Inventory"),
      makeApp("accounting", "Accounting"),
      makeApp("hr", "HR"),
      makeApp("projects", "Projects"),
    ];

    // No overrides and no admin default => first 4 apps
    expect(resolvePinnedApps(apps, {}).map((a) => a.apiName)).toEqual([
      "crm",
      "sales",
      "inventory",
      "accounting",
    ]);

    // Admin default wins when user has no override
    const adminApps = [
      makeApp("crm", "CRM", false),
      makeApp("sales", "Sales", true),
      makeApp("hr", "HR", true),
      makeApp("projects", "Projects", false),
    ];
    expect(resolvePinnedApps(adminApps, {}).map((a) => a.apiName)).toEqual(["sales", "hr"]);

    // User override beats admin default
    togglePinnedApp("MAIN", "sales", false);
    togglePinnedApp("MAIN", "projects", true);
    const overrides = loadPinnedAppOverrides("MAIN");
    expect(resolvePinnedApps(adminApps, overrides).map((a) => a.apiName)).toEqual([
      "hr",
      "projects",
    ]);

    // Recent unpinned apps caps at 4 and strictly excludes pinned apps
    pushRecentApp("MAIN", "hr");
    pushRecentApp("MAIN", "projects");
    pushRecentApp("MAIN", "crm");
    pushRecentApp("MAIN", "sales");
    pushRecentApp("MAIN", "inventory");
    pushRecentApp("MAIN", "accounting");
    pushRecentApp("MAIN", "support");

    const history = loadRecentApps("MAIN");
    const pinnedSet = new Set(["hr", "projects"]);
    const allWithSupport = [...apps, makeApp("support", "Support")];
    const recentUnpinned = getRecentUnpinnedApps(allWithSupport, pinnedSet, history, 4);
    expect(recentUnpinned.map((a) => a.apiName)).toEqual([
      "support",
      "accounting",
      "inventory",
      "sales",
    ]);
  });

  it("V222: LunarDesktopLauncher renders pinned apps and up to 4 recent unpinned apps with pin/unpin controls", () => {
    const pinned = [makeApp("crm", "CRM", true), makeApp("sales", "Sales", true)];
    const recent = [
      makeApp("hr", "HR", false),
      makeApp("projects", "Projects", false),
      makeApp("inventory", "Inventory", false),
      makeApp("support", "Support", false),
    ];
    const onTogglePin = vi.fn();
    const onOpenApp = vi.fn();
    const onOpenLaunchpad = vi.fn();

    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <LunarDesktopLauncher
            companyCode="MAIN"
            pinnedApps={pinned}
            recentUnpinnedApps={recent}
            onTogglePin={onTogglePin}
            onOpenApp={onOpenApp}
            onOpenLaunchpad={onOpenLaunchpad}
          />
        </MemoryRouter>
      </I18nextProvider>,
    );

    expect(screen.getByTestId("lunar-desktop-launcher")).toBeInTheDocument();
    expect(screen.getByTestId("launcher-app-crm")).toBeInTheDocument();
    expect(screen.getByTestId("launcher-app-sales")).toBeInTheDocument();
    expect(screen.getByTestId("recent-apps-section")).toBeInTheDocument();
    expect(screen.getByTestId("launcher-app-hr")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("unpin-app-crm"));
    expect(onTogglePin).toHaveBeenCalledWith("crm", false);

    fireEvent.click(screen.getByTestId("pin-recent-app-hr"));
    expect(onTogglePin).toHaveBeenCalledWith("hr", true);

    fireEvent.click(screen.getByTestId("launcher-app-sales"));
    expect(onOpenApp).toHaveBeenCalledWith("sales");
  });

  it("V223: LunarBottomDock hides admin links for non-admins and AppLaunchpadOverlay searches and pins apps", () => {
    const crmApp = makeApp("crm", "CRM", true);
    const apps = [
      crmApp,
      makeApp("sales", "Sales", false),
      makeApp("inventory", "Inventory", false),
    ];
    const onOpenLaunchpad = vi.fn();
    const onClose = vi.fn();
    const onTogglePin = vi.fn();
    const onOpenApp = vi.fn();

    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <LunarBottomDock
            companyCode="MAIN"
            pinnedApps={[crmApp]}
            isAdmin={false}
            launchpadOpen={false}
            onOpenLaunchpad={onOpenLaunchpad}
            onOpenApp={onOpenApp}
          />
        </MemoryRouter>
      </I18nextProvider>,
    );

    expect(screen.getByTestId("lunar-bottom-dock")).toBeInTheDocument();
    expect(screen.getByTestId("dock-app-drawer-btn")).toBeInTheDocument();
    expect(screen.queryByTestId("dock-builder-btn")).toBeNull();
    expect(screen.queryByTestId("dock-settings-btn")).toBeNull();

    fireEvent.click(screen.getByTestId("dock-app-drawer-btn"));
    expect(onOpenLaunchpad).toHaveBeenCalledTimes(1);

    rerender(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <LunarBottomDock
            companyCode="MAIN"
            pinnedApps={[crmApp]}
            isAdmin={true}
            launchpadOpen={true}
            onOpenLaunchpad={onOpenLaunchpad}
            onOpenApp={onOpenApp}
          />
          <AppLaunchpadOverlay
            open={true}
            companyCode="MAIN"
            apps={apps}
            pinnedApiNames={new Set(["crm"])}
            onClose={onClose}
            onTogglePin={onTogglePin}
            onOpenApp={onOpenApp}
          />
        </MemoryRouter>
      </I18nextProvider>,
    );

    expect(screen.getByTestId("dock-builder-btn")).toBeInTheDocument();
    expect(screen.getByTestId("dock-settings-btn")).toBeInTheDocument();
    expect(screen.getByTestId("app-launchpad-overlay")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("launchpad-search-input"), {
      target: { value: "inv" },
    });
    expect(screen.getByTestId("launchpad-app-card-inventory")).toBeInTheDocument();
    expect(screen.queryByTestId("launchpad-app-card-crm")).toBeNull();

    fireEvent.click(screen.getByTestId("launchpad-pin-toggle-inventory"));
    expect(onTogglePin).toHaveBeenCalledWith("inventory", true);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("V224: Brand logo PNG assets exist and EN/AR i18n parity is 100%", () => {
    const repoRoot = path.resolve(process.cwd(), "../..");
    expect(fs.existsSync(path.join(repoRoot, "apps/web/public/brand/silver-moon-logo.png"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(repoRoot, "apps/web/public/brand/silver-moon-mark.png"))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(repoRoot, "apps/docs/static/img/logo.png"))).toBe(true);

    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);
    expect(Array.from(enMap.keys()).sort()).toEqual(Array.from(arMap.keys()).sort());
    for (const [key, placeholders] of enMap.entries()) {
      expect(arMap.get(key)).toEqual(placeholders);
    }
  });
});
