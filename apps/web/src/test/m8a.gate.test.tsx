import {
  canonicalizeSmappJson,
  compareSemver,
  ERROR_CODES,
  SMAPP_FORMAT_VERSION,
  SmappPackageSchema,
} from "@erp/shared";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PackageExportCard } from "@/features/builder/packages/PackageExportCard";
import { PackageHistoryTable } from "@/features/builder/packages/PackageHistoryTable";
import { PackageImportCard } from "@/features/builder/packages/PackageImportCard";
import * as packagesApi from "@/lib/api/packages";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

function wrap(ui: ReactElement): ReactElement {
  return <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>;
}

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

const samplePkg = {
  formatVersion: 1 as const,
  manifest: {
    apiName: "crm_lite",
    label: "CRM Lite",
    version: "1.0.0",
    exportedAt: "2026-12-03T00:00:00.000Z",
    dependencies: [],
  },
  models: [
    {
      apiName: "lead",
      label: "Lead",
      scope: "company" as const,
      fields: [
        {
          apiName: "name",
          label: "Name",
          type: "text" as const,
          required: true,
          unique: false,
          config: {},
        },
      ],
      indexes: [],
    },
  ],
  sequences: [],
  workflows: [],
  rules: [],
  scripts: [],
  actions: [],
  wizards: [],
  printTemplates: [],
  dashboards: [],
  schedules: [],
  permissions: [
    {
      role: "sales",
      modelApiName: "lead",
      canRead: true,
      canCreate: true,
      canUpdate: false,
      canDelete: false,
    },
  ],
};

describe("M8a Builder Packages UI & Contracts (V109-V112)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    void i18n.changeLanguage("en");
  });

  it("V109: validates SmappPackageSchema, canonicalizeSmappJson, compareSemver, and M8a error codes", () => {
    expect(SMAPP_FORMAT_VERSION).toBe(1);
    const parsed = SmappPackageSchema.parse(samplePkg);
    expect(parsed.manifest.apiName).toBe("crm_lite");

    const jsonA = canonicalizeSmappJson({ b: 2, a: { d: 4, c: 3 } });
    const jsonB = canonicalizeSmappJson({ a: { c: 3, d: 4 }, b: 2 });
    expect(jsonA).toBe(jsonB);

    expect(compareSemver("1.1.0", "1.0.0")).toBe("upgrade");
    expect(compareSemver("2.0.0", "1.9.9")).toBe("upgrade");
    expect(compareSemver("1.0.0", "1.0.0")).toBe("same");
    expect(compareSemver("0.9.9", "1.0.0")).toBe("downgrade");

    expect(ERROR_CODES).toContain("PACKAGE_INVALID");
    expect(ERROR_CODES).toContain("PACKAGE_MISSING_DEPENDENCY");
    expect(ERROR_CODES).toContain("PACKAGE_DOWNGRADE_BLOCKED");
    expect(ERROR_CODES).toContain("PACKAGE_CONFIRMATION_REQUIRED");
    expect(ERROR_CODES).toContain("PACKAGE_SCOPE_CONFLICT");
    expect(ERROR_CODES).toContain("PACKAGE_NOT_FOUND");
  });

  it("V110: PackageExportCard validates semver and triggers export download", async () => {
    const user = userEvent.setup();
    const exportSpy = vi.spyOn(packagesApi, "exportAppPackage").mockResolvedValue({
      fileName: "crm_lite-1.2.0.smapp",
      checksumSha256: "a".repeat(64),
      package: samplePkg,
    });
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:mock-url");
    URL.revokeObjectURL = vi.fn();

    render(
      wrap(
        <PackageExportCard
          apps={[
            {
              id: "app1",
              apiName: "crm_lite",
              label: "CRM Lite",
            },
          ]}
        />,
      ),
    );

    const versionInput = screen.getByLabelText("Version (semver)");
    await user.clear(versionInput);
    await user.type(versionInput, "bad");
    await user.click(screen.getByRole("button", { name: "Export .smapp" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Version must follow strict semver (e.g. 1.0.0).",
    );
    expect(exportSpy).not.toHaveBeenCalled();

    await user.clear(versionInput);
    await user.type(versionInput, "1.2.0");
    await user.click(screen.getByLabelText("Include role permission templates"));
    await user.click(screen.getByRole("button", { name: "Export .smapp" }));

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith("app1", {
        version: "1.2.0",
        includePermissions: true,
      });
    });

    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });

  it("V111: PackageImportCard auto-plans on file upload, shows blockers/warnings, and applies when confirmed", async () => {
    const user = userEvent.setup();
    const planSpy = vi.spyOn(packagesApi, "planAppPackage").mockResolvedValue({
      mode: "upgrade",
      appApiName: "crm_lite",
      appLabel: "CRM Lite",
      incomingVersion: "1.0.0",
      currentVersion: "1.0.0",
      versionComparison: "same",
      checksumSha256: "b".repeat(64),
      blockers: [],
      warnings: [{ code: "PACKAGE_SAME_VERSION", message: "Version 1.0.0 already installed" }],
      modelPlans: [
        {
          modelApiName: "lead",
          action: "update",
          newFieldCount: 1,
          existingFieldCount: 1,
          highestClass: "safe",
          stepCount: 1,
          steps: [],
          warnings: [],
        },
      ],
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
        permissions: 1,
      },
      hasPermissions: true,
    });
    const applySpy = vi.spyOn(packagesApi, "applyAppPackage").mockResolvedValue({
      install: {
        id: "00000000-0000-0000-0000-000000000001",
        appId: "app1",
        appApiName: "crm_lite",
        packageVersion: "1.0.0",
        previousVersion: "1.0.0",
        mode: "upgrade",
        checksumSha256: "b".repeat(64),
        summary: {},
        installedBy: "admin",
        installedAt: "2026-12-03T00:00:00.000Z",
      },
      plan: {} as never,
    });

    render(wrap(<PackageImportCard />));

    const fileInput = screen.getByLabelText("Package file (.smapp)") as HTMLInputElement;
    const file = new File([JSON.stringify(samplePkg)], "crm_lite-1.0.0.smapp", {
      type: "application/json",
    });
    await user.upload(fileInput, file);

    await waitFor(() => expect(planSpy).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Version 1.0.0 already installed")).toBeInTheDocument();

    const applyBtn = screen.getByRole("button", { name: "Apply package" });
    expect(applyBtn).toBeDisabled();

    await user.click(screen.getByLabelText("I acknowledge the warnings above and want to proceed"));
    await user.click(screen.getByLabelText("Apply role permission templates (non-destructive)"));
    expect(applyBtn).toBeEnabled();

    await user.click(applyBtn);
    await waitFor(() =>
      expect(applySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          confirmWarnings: true,
          applyPermissions: true,
        }),
      ),
    );
  });

  it("V112: PackageHistoryTable renders accessible scrollable region and 100% EN/AR i18n parity", () => {
    render(
      wrap(
        <PackageHistoryTable
          records={[
            {
              id: "00000000-0000-0000-0000-000000000002",
              appId: "app1",
              appApiName: "crm_lite",
              packageVersion: "1.1.0",
              previousVersion: "1.0.0",
              mode: "upgrade",
              checksumSha256: "abcdef1234567890",
              summary: {},
              installedBy: "admin",
              installedByName: "Admin User",
              installedAt: "2026-12-03T00:00:00.000Z",
            },
          ]}
        />,
      ),
    );

    const region = screen.getByRole("region", { name: "Package install history table" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(screen.getByText("crm_lite")).toBeInTheDocument();
    expect(screen.getByText("1.0.0 → 1.1.0")).toBeInTheDocument();
    expect(screen.getByText("abcdef123456")).toBeInTheDocument();

    const enKeys = collectKeys(en as Record<string, unknown>);
    const arKeys = collectKeys(ar as Record<string, unknown>);
    expect(arKeys).toEqual(enKeys);
  });
});
