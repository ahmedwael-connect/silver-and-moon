import { type AppCompatibilityReport, ERROR_CODES, type PackagePlanResponse } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppCompatibilityCard } from "@/features/builder/AppCompatibilityCard";
import { PackageImportCard } from "@/features/builder/packages/PackageImportCard";
import * as compatApi from "@/lib/api/compat";
import * as packagesApi from "@/lib/api/packages";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && "version" in opts) return `${key}:${String(opts.version)}`;
      if (opts && "sdkVersion" in opts) return `${key}:${String(opts.sdkVersion)}`;
      if (opts && "from" in opts && "to" in opts) {
        return `${key}:${String(opts.from)}->${String(opts.to)}`;
      }
      return key;
    },
    i18n: { language: "en" },
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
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

function renderWithQuery(ui: ReactElement): ReturnType<typeof render> {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("M24 Zero-Rewrite Version Compatibility Engine — Web Unit Gate (V167–V170)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("V167: en.json and ar.json have 100% key/placeholder parity and cover all M24 compatibility & error keys", () => {
    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    expect(Array.from(enMap.keys()).sort()).toEqual(Array.from(arMap.keys()).sort());
    for (const [key, placeholders] of enMap.entries()) {
      expect(arMap.get(key)).toEqual(placeholders);
    }

    for (const code of [
      "PLATFORM_VERSION_TOO_OLD",
      "UNSUPPORTED_FORMAT_VERSION",
      "UNSUPPORTED_SDK_VERSION",
    ] as const) {
      expect(ERROR_CODES).toContain(code);
      expect(enMap.has(`errors.${code}`)).toBe(true);
      expect(arMap.has(`errors.${code}`)).toBe(true);
    }

    expect(enMap.has("builder.packages.import.compatBanner.title")).toBe(true);
    expect(enMap.has("builder.compatibility.title")).toBe(true);
    expect(enMap.has("builder.compatibility.upgradeSdk")).toBe(true);
  });

  it("V168: PackageImportCard renders Compatibility & Auto-Migration banner when plan.compatibility has appliedMigrations", async () => {
    const planResponse: PackagePlanResponse = {
      mode: "install",
      appApiName: "legacy_crm",
      appLabel: "Legacy CRM",
      incomingVersion: "1.0.0",
      currentVersion: null,
      versionComparison: null,
      checksumSha256: "abc123",
      signatureStatus: "unsigned",
      locked: false,
      requiresLicense: false,
      publisher: null,
      keyId: null,
      licenseStatus: "not_required",
      blockers: [],
      warnings: [],
      modelPlans: [],
      itemCounts: {
        models: 1,
        sequences: 0,
        workflows: 0,
        rules: 0,
        scripts: 0,
        actions: 0,
        wizards: 0,
        printTemplates: 0,
        dashboards: 0,
        schedules: 0,
        permissions: 0,
      },
      hasPermissions: false,
      compatibility: {
        sourceFormatVersion: 1,
        targetFormatVersion: 2,
        effectiveSdkVersion: "1.5",
        minPlatformVersion: null,
        migrated: true,
        appliedMigrations: [
          {
            id: "v1_to_v2_format_version",
            fromVersion: 1,
            toVersion: 2,
            description: "Upgraded package formatVersion from 1 to 2",
          },
          {
            id: "v1_to_v2_relation_field_alias",
            fromVersion: 1,
            toVersion: 2,
            description: 'Normalized legacy field type "relation" to "many_to_one"',
          },
        ],
      },
    };

    vi.spyOn(packagesApi, "planAppPackage").mockResolvedValue(planResponse);

    renderWithQuery(
      <PackageImportCard
        selectedStarter={{
          fileName: "legacy_crm-1.0.0.smapp",
          requestId: 1,
          package: {
            formatVersion: 1,
            manifest: {
              apiName: "legacy_crm",
              label: "Legacy CRM",
              version: "1.0.0",
              exportedAt: "2025-01-01T00:00:00.000Z",
              dependencies: [],
            },
            models: [],
            sequences: [],
            workflows: [],
            rules: [],
            scripts: [],
            actions: [],
            wizards: [],
            printTemplates: [],
            dashboards: [],
            schedules: [],
          },
        }}
      />,
    );

    const banner = await screen.findByTestId("compat-migration-banner");
    expect(banner).toBeTruthy();
    expect(banner.textContent).toContain("Upgraded package formatVersion from 1 to 2");
    expect(banner.textContent).toContain(
      'Normalized legacy field type "relation" to "many_to_one"',
    );
  });

  it("V169: AppCompatibilityCard renders status badge, applied migrations, and recorded runtime notices", async () => {
    const report: AppCompatibilityReport = {
      appId: "app_legacy",
      appApiName: "legacy_crm",
      platformVersion: "2.0.0",
      sdkVersion: "1.5",
      latestSdkVersion: "2.0",
      sourceFormatVersion: 1,
      status: "deprecation_hints",
      appliedMigrations: [
        {
          id: "v1_to_v2_default_sdk_version",
          fromVersion: 1,
          toVersion: 2,
          description: 'Assigned default sdkVersion "1.5" for formatVersion 1 package',
        },
      ],
      notices: [
        {
          id: "notice-1",
          appId: "app_legacy",
          scriptId: "scr-1",
          scriptName: "legacy_hook",
          code: "SHIM_DB_FIND",
          message: "db.find() is deprecated in SDK 2.0; use db.query() instead",
          severity: "warning",
          hitCount: 3,
          lastSeenAt: "2026-12-13T12:00:00.000Z",
        },
      ],
    };

    vi.spyOn(compatApi, "getAppCompatibility").mockResolvedValue(report);

    renderWithQuery(<AppCompatibilityCard appId="app_legacy" />);

    const badge = await screen.findByTestId("compat-status-badge");
    expect(badge.textContent).toContain("builder.compatibility.status.deprecation_hints");
    expect(screen.getByTestId("compat-sdk-version").textContent).toBe("1.5");
    expect(screen.getByTestId("compat-notices-list").textContent).toContain("SHIM_DB_FIND");
    expect(screen.getByTestId("upgrade-sdk-btn")).toBeTruthy();
    expect(screen.getByTestId("clear-compat-notices-btn")).toBeTruthy();
  });

  it("V170: AppCompatibilityCard Clear Notices and Upgrade SDK to 2.0 actions update state via PATCH API", async () => {
    const initialReport: AppCompatibilityReport = {
      appId: "app_legacy",
      appApiName: "legacy_crm",
      platformVersion: "2.0.0",
      sdkVersion: "1.5",
      latestSdkVersion: "2.0",
      sourceFormatVersion: 2,
      status: "deprecation_hints",
      appliedMigrations: [],
      notices: [
        {
          id: "notice-1",
          appId: "app_legacy",
          scriptId: "scr-1",
          scriptName: "legacy_hook",
          code: "SHIM_PLAIN_HOOK_RETURN",
          message: "Returning a plain object is deprecated",
          severity: "warning",
          hitCount: 1,
          lastSeenAt: "2026-12-13T12:00:00.000Z",
        },
      ],
    };

    const clearedReport: AppCompatibilityReport = {
      ...initialReport,
      notices: [],
      status: "compat_shim",
    };

    const upgradedReport: AppCompatibilityReport = {
      ...clearedReport,
      sdkVersion: "2.0",
      status: "native",
    };

    vi.spyOn(compatApi, "getAppCompatibility").mockResolvedValue(initialReport);
    const patchSpy = vi
      .spyOn(compatApi, "updateAppCompatibility")
      .mockResolvedValueOnce(clearedReport)
      .mockResolvedValueOnce(upgradedReport);

    renderWithQuery(<AppCompatibilityCard appId="app_legacy" />);

    const clearBtn = await screen.findByTestId("clear-compat-notices-btn");
    fireEvent.click(clearBtn);

    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledWith("app_legacy", { clearNotices: true });
      expect(screen.getByTestId("compat-status-badge").textContent).toContain(
        "builder.compatibility.status.compat_shim",
      );
    });

    const upgradeBtn = screen.getByTestId("upgrade-sdk-btn");
    fireEvent.click(upgradeBtn);

    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledWith("app_legacy", { sdkVersion: "2.0" });
      expect(screen.getByTestId("compat-status-badge").textContent).toContain(
        "builder.compatibility.status.native",
      );
      expect(screen.getByTestId("compat-sdk-version").textContent).toBe("2.0");
    });
  });
});
