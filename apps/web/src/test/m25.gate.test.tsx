import { ERROR_CODES, type GalleryAppCardDto, type GalleryPlanResponseDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  canUninstallApp,
  filterGalleryApps,
  isPurgeConfirmValid,
} from "@/features/builder/gallery/gallery-helpers";
import * as galleryApi from "@/lib/api/gallery";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import { BuilderGalleryPage } from "@/routes/builder-gallery";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      if (opts && "app" in opts) return `${key}:${String(opts.app)}`;
      if (opts && "count" in opts) return `${key}:${String(opts.count)}`;
      return key;
    },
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

function renderWithProviders(ui: ReactElement): void {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

const SAMPLE_APPS: GalleryAppCardDto[] = [
  {
    apiName: "core_crm",
    label: "Core CRM",
    description: "Customer management",
    category: "Sales",
    author: "Silver & Moon",
    availableVersion: "1.0.0",
    installedVersion: "1.0.0",
    status: "installed",
    sourceKind: "smapp_file",
    sourceHash: "abc123",
    depends: [],
    dependents: ["billing_ext"],
    modelCount: 2,
    sdkVersion: "2.0",
    minPlatformVersion: null,
    compatible: true,
    compatibilityReason: null,
    uninstalledAt: null,
    iconConfig: null,
  },
  {
    apiName: "billing_ext",
    label: "Billing Extension",
    description: "Invoicing add-on",
    category: "Finance",
    author: "Silver & Moon",
    availableVersion: "1.2.0",
    installedVersion: null,
    status: "available",
    sourceKind: "folder",
    sourceHash: "def456",
    depends: ["core_crm"],
    dependents: [],
    modelCount: 1,
    sdkVersion: "2.0",
    minPlatformVersion: null,
    compatible: true,
    compatibilityReason: null,
    uninstalledAt: null,
    iconConfig: null,
  },
];

describe("M25 App Gallery — Web Unit Gate (V171–V174)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("V171: filterGalleryApps filters by search query and status filter cleanly", () => {
    expect(filterGalleryApps(SAMPLE_APPS, "", "all")).toHaveLength(2);
    expect(filterGalleryApps(SAMPLE_APPS, "finance", "all").map((a) => a.apiName)).toEqual([
      "billing_ext",
    ]);
    expect(filterGalleryApps(SAMPLE_APPS, "", "installed").map((a) => a.apiName)).toEqual([
      "core_crm",
    ]);
    expect(filterGalleryApps(SAMPLE_APPS, "core", "available")).toEqual([]);
  });

  it("V172: BuilderGalleryPage renders cards, triggers scan on Refresh/Scan, and opens Install Plan modal", async () => {
    vi.spyOn(galleryApi, "getGalleryApps").mockResolvedValue({
      scannedRoots: ["/apps"],
      apps: SAMPLE_APPS,
      errors: [],
    });
    const scanSpy = vi.spyOn(galleryApi, "scanGalleryApps").mockResolvedValue({
      scannedRoots: ["/apps"],
      apps: SAMPLE_APPS,
      errors: [],
    });
    const planPayload: GalleryPlanResponseDto = {
      targetAppApiName: "billing_ext",
      installOrder: ["core_crm", "billing_ext"],
      steps: [
        {
          appApiName: "core_crm",
          label: "Core CRM",
          action: "already_installed",
          fromVersion: "1.0.0",
          toVersion: "1.0.0",
          packagePlan: null,
        },
        {
          appApiName: "billing_ext",
          label: "Billing Extension",
          action: "install",
          fromVersion: null,
          toVersion: "1.2.0",
          packagePlan: null,
        },
      ],
      blockers: [],
    };
    const planSpy = vi.spyOn(galleryApi, "planGalleryInstall").mockResolvedValue(planPayload);

    renderWithProviders(<BuilderGalleryPage />);

    await screen.findByTestId("gallery-card-billing_ext");
    fireEvent.click(screen.getByTestId("gallery-scan-btn"));
    await waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId("gallery-install-btn-billing_ext"));
    await waitFor(() => expect(planSpy).toHaveBeenCalledWith("billing_ext", {}));
    await screen.findByTestId("gallery-plan-dialog");
    expect(screen.getByTestId("gallery-confirm-install-btn")).toBeEnabled();
  });

  it("V173: Uninstall dialog blocks when dependents exist and enforces exact appApiName for Purge confirmation", async () => {
    const firstApp = SAMPLE_APPS[0];
    const secondApp = SAMPLE_APPS[1];
    if (!firstApp || !secondApp) {
      throw new Error("Expected sample apps");
    }
    expect(canUninstallApp(firstApp)).toBe(false);
    expect(canUninstallApp(secondApp)).toBe(true);
    expect(isPurgeConfirmValid("core_crm", "core_crm")).toBe(true);
    expect(isPurgeConfirmValid("core_crm", "wrong")).toBe(false);

    const standaloneInstalled: GalleryAppCardDto = {
      ...firstApp,
      dependents: [],
    };
    vi.spyOn(galleryApi, "getGalleryApps").mockResolvedValue({
      scannedRoots: ["/apps"],
      apps: [standaloneInstalled],
      errors: [],
    });

    renderWithProviders(<BuilderGalleryPage />);
    await screen.findByTestId("gallery-uninstall-btn-core_crm");
    fireEvent.click(screen.getByTestId("gallery-uninstall-btn-core_crm"));
    await screen.findByTestId("gallery-uninstall-dialog");

    fireEvent.click(screen.getByTestId("gallery-mode-purge-btn"));
    const confirmBtn = screen.getByTestId("gallery-confirm-uninstall-btn");
    expect(confirmBtn).toBeDisabled();

    fireEvent.change(screen.getByTestId("gallery-purge-confirm-input"), {
      target: { value: "core_crm" },
    });
    expect(confirmBtn).toBeEnabled();
  });

  it("V174: en.json and ar.json have 100% parity for builder.gallery and GALLERY_* error keys", () => {
    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    const galleryKeys = [...enMap.keys()].filter(
      (k) => k.startsWith("builder.gallery.") || k.startsWith("errors.GALLERY_"),
    );
    expect(galleryKeys.length).toBeGreaterThan(20);

    for (const key of galleryKeys) {
      expect(arMap.has(key), `Missing AR key: ${key}`).toBe(true);
      expect(arMap.get(key)).toEqual(enMap.get(key));
    }

    const m25Codes = ERROR_CODES.filter((c) => c.startsWith("GALLERY_"));
    expect(m25Codes).toHaveLength(5);
    for (const code of m25Codes) {
      expect(enMap.has(`errors.${code}`)).toBe(true);
      expect(arMap.has(`errors.${code}`)).toBe(true);
    }
  });
});
