import {
  type CatalogApp,
  ERROR_CODES,
  isSafeMenuTargetUrl,
  validateAppMenuNodes,
  validateSettingValue,
} from "@erp/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { computeMenuNodeDepth } from "@/features/builder/AppMenuTreeEditor";
import { AppTopBarMenus, resolveMenuHref, resolveMenuLabel } from "@/features/shell/AppTopBarMenus";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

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

describe("M21 Nested App Menus & App/Model Settings — Web Unit Gate (V155–V158)", () => {
  it("V155: validateAppMenuNodes and computeMenuNodeDepth enforce max depth 3, reject cycles, and reject unsafe URLs", () => {
    const valid3Level = [
      { id: "f1", parentId: null, kind: "folder" as const, label: "Sales", sequence: 0 },
      { id: "f2", parentId: "f1", kind: "folder" as const, label: "Reports", sequence: 1 },
      {
        id: "m1",
        parentId: "f2",
        kind: "model" as const,
        label: "Orders",
        modelId: "mod_1",
        sequence: 2,
      },
    ];
    expect(validateAppMenuNodes(valid3Level)).toBeNull();
    expect(computeMenuNodeDepth(valid3Level, "m1")).toBe(3);

    const depth4 = [
      ...valid3Level.slice(0, 2),
      { id: "f3", parentId: "f2", kind: "folder" as const, label: "Deep", sequence: 2 },
      {
        id: "m1",
        parentId: "f3",
        kind: "model" as const,
        label: "Orders",
        modelId: "mod_1",
        sequence: 3,
      },
    ];
    expect(validateAppMenuNodes(depth4)?.code).toBe("APP_MENU_DEPTH_EXCEEDED");

    const cycle = [
      { id: "a", parentId: "b", kind: "folder" as const, label: "A", sequence: 0 },
      { id: "b", parentId: "a", kind: "folder" as const, label: "B", sequence: 1 },
    ];
    expect(validateAppMenuNodes(cycle)?.code).toBe("APP_MENU_CYCLE");

    expect(isSafeMenuTargetUrl("https://example.com/docs")).toBe(true);
    expect(isSafeMenuTargetUrl("/c/MAIN/dashboards")).toBe(true);
    expect(isSafeMenuTargetUrl("javascript:alert(1)")).toBe(false);
    expect(
      validateAppMenuNodes([
        {
          id: "l1",
          parentId: null,
          kind: "link" as const,
          label: "Bad",
          targetUrl: "javascript:alert(1)",
          sequence: 0,
        },
      ])?.code,
    ).toBe("INVALID_INPUT");
  });

  it("V156: AppTopBarMenus renders nested folder triggers when menus exist and falls back to flat model links when empty", () => {
    const baseApp: CatalogApp = {
      apiName: "sales",
      label: "Sales",
      models: [
        {
          apiName: "order",
          label: "Orders",
          scope: "company",
          revision: 1,
          permissions: { read: true, create: true, update: true, delete: true },
          fields: [],
        },
      ],
      menus: [],
      hasSettings: false,
    };

    const { unmount } = render(
      <MemoryRouter>
        <AppTopBarMenus app={baseApp} companyCode="MAIN" />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("app-flat-menus")).toBeTruthy();
    expect(screen.getByTestId("submenu-model-order")).toBeTruthy();
    unmount();

    const nestedApp: CatalogApp = {
      ...baseApp,
      menus: [
        {
          id: "mn_1",
          appId: "app_1",
          parentId: null,
          kind: "folder",
          label: "Operations",
          sequence: 0,
          packageManaged: false,
          children: [
            {
              id: "mn_2",
              appId: "app_1",
              parentId: "mn_1",
              kind: "model",
              label: "Orders",
              modelId: "mod_1",
              modelApiName: "order",
              sequence: 0,
              packageManaged: false,
              children: [],
            },
          ],
        },
      ],
    };

    render(
      <MemoryRouter>
        <AppTopBarMenus app={nestedApp} companyCode="MAIN" />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("app-nested-menus")).toBeTruthy();
    expect(screen.getByTestId("app-menu-folder-mn_1")).toBeTruthy();
  });

  it("V157: resolveMenuLabel, resolveMenuHref, and validateSettingValue handle localization, links, and all 5 setting types", () => {
    expect(resolveMenuLabel({ label: "Sales", labelAr: "المبيعات" }, "en")).toBe("Sales");
    expect(resolveMenuLabel({ label: "Sales", labelAr: "المبيعات" }, "ar")).toBe("المبيعات");
    expect(resolveMenuLabel({ label: "Sales", labelAr: null }, "ar")).toBe("Sales");

    expect(
      resolveMenuHref(
        { kind: "model", modelApiName: "order", dashboardId: null, targetUrl: null },
        "MAIN",
        "sales",
      ),
    ).toEqual({ href: "/c/MAIN/apps/sales/order", external: false });
    expect(
      resolveMenuHref(
        { kind: "link", modelApiName: null, dashboardId: null, targetUrl: "https://example.com" },
        "MAIN",
        "sales",
      ),
    ).toEqual({ href: "https://example.com", external: true });

    expect(validateSettingValue("boolean", [], true)).toBeNull();
    expect(validateSettingValue("boolean", [], "true")).not.toBeNull();
    expect(validateSettingValue("number", [], 42)).toBeNull();
    expect(validateSettingValue("number", [], Number.NaN)).not.toBeNull();
    expect(validateSettingValue("text", [], "hello")).toBeNull();
    expect(validateSettingValue("select", [{ value: "a", label: "A" }], "a")).toBeNull();
    expect(validateSettingValue("select", [{ value: "a", label: "A" }], "b")).not.toBeNull();
    expect(validateSettingValue("json", [], { ok: true })).toBeNull();
  });

  it("V158: en.json and ar.json have 100% key/placeholder parity and cover all M21 error codes", () => {
    const enFlat = flattenKeysWithPlaceholders(en as unknown as Record<string, unknown>);
    const arFlat = flattenKeysWithPlaceholders(ar as unknown as Record<string, unknown>);

    expect(Array.from(enFlat.keys()).sort()).toEqual(Array.from(arFlat.keys()).sort());
    for (const [key, placeholders] of enFlat.entries()) {
      expect(arFlat.get(key), `Placeholder mismatch for ${key}`).toEqual(placeholders);
    }

    const m21Codes = [
      "APP_MENU_DEPTH_EXCEEDED",
      "APP_MENU_CYCLE",
      "SETTING_DEFINITION_NOT_FOUND",
      "SETTING_KEY_DUPLICATE",
      "SETTING_VALUE_INVALID",
    ] as const;
    for (const code of m21Codes) {
      expect(ERROR_CODES).toContain(code);
      expect(enFlat.has(`errors.${code}`)).toBe(true);
      expect(arFlat.has(`errors.${code}`)).toBe(true);
    }
  });
});
