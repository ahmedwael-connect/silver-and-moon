import {
  ERROR_CODES,
  getSmappSigningPayload,
  PackagePlanResponseSchema,
  SMAPP_FORMAT_VERSION,
  SMAPP_LICENSE_FORMAT_VERSION,
  SmappLicensePayloadSchema,
  SmappLicenseTokenSchema,
  SmappPackageSchema,
  SmappScriptSchema,
  SmappSignatureSchema,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModelRulesCard } from "@/features/builder/automation/ModelRulesCard";
import { PackageImportCard } from "@/features/builder/packages/PackageImportCard";
import { PackageLicensesCard } from "@/features/builder/packages/PackageLicensesCard";
import * as packagesApi from "@/lib/api/packages";
import * as rulesApi from "@/lib/api/rules";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

function wrap(ui: ReactElement): ReactElement {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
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

const signedSamplePkg = {
  formatVersion: SMAPP_FORMAT_VERSION,
  manifest: {
    apiName: "paid_crm",
    label: "Paid CRM",
    version: "1.0.0",
    exportedAt: "2026-12-03T00:00:00.000Z",
    dependencies: [],
  },
  models: [
    {
      apiName: "lead",
      label: "Lead",
      scope: "shared" as const,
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
  scripts: [
    {
      name: "lead_hook",
      label: "Lead Hook",
      trigger: "before_create" as const,
      modelApiName: "lead",
      sealed: true,
      compiledJs: "return {};",
      enabled: true,
    },
  ],
  actions: [],
  wizards: [],
  printTemplates: [],
  dashboards: [],
  schedules: [],
  signature: {
    algorithm: "ed25519" as const,
    keyId: "pub_test_1",
    publisher: "Acme Publisher",
    signedAt: "2026-12-03T00:00:00.000Z",
    locked: true,
    requiresLicense: true,
    signatureBase64: "AAAA",
  },
};

describe("M8b Web Unit Gate (V113-V116)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("V113: @erp/shared M8b schemas (SmappSignatureSchema, getSmappSigningPayload, sealed SmappScriptSchema, license schemas & error codes)", () => {
    const parsedPkg = SmappPackageSchema.parse(signedSamplePkg);
    expect(parsedPkg.signature?.algorithm).toBe("ed25519");

    const sig = SmappSignatureSchema.parse(signedSamplePkg.signature);
    expect(sig.locked).toBe(true);
    expect(sig.requiresLicense).toBe(true);

    const payloadJson = getSmappSigningPayload(parsedPkg);
    expect(payloadJson).not.toContain('"signatureBase64"');
    expect(payloadJson).toContain('"signature"');
    expect(payloadJson).toContain('"locked": true');
    expect(payloadJson).toContain('"requiresLicense": true');

    // Sealed script validation
    expect(
      SmappScriptSchema.safeParse({
        name: "s1",
        label: "S1",
        trigger: "action",
        sealed: true,
        compiledJs: "return 1;",
      }).success,
    ).toBe(true);
    expect(
      SmappScriptSchema.safeParse({
        name: "s2",
        label: "S2",
        trigger: "action",
        sealed: true,
      }).success,
    ).toBe(false);
    expect(
      SmappScriptSchema.safeParse({
        name: "s3",
        label: "S3",
        trigger: "action",
        sealed: false,
      }).success,
    ).toBe(false);

    // License schemas
    const licPayload = SmappLicensePayloadSchema.parse({
      formatVersion: SMAPP_LICENSE_FORMAT_VERSION,
      appApiName: "paid_crm",
      licensee: "Cairo Traders",
      issuedAt: "2026-12-03T00:00:00.000Z",
      maxCompanies: 5,
    });
    expect(licPayload.maxCompanies).toBe(5);

    const licToken = SmappLicenseTokenSchema.parse({
      ...licPayload,
      keyId: "pub_test_1",
      signatureBase64: "BBBB",
    });
    expect(licToken.keyId).toBe("pub_test_1");

    for (const code of [
      "APP_LOCKED",
      "PACKAGE_SIGNATURE_INVALID",
      "PACKAGE_KEY_UNTRUSTED",
      "PACKAGE_PUBLISHER_MISMATCH",
      "PACKAGE_LICENSE_REQUIRED",
      "PACKAGE_LICENSE_INVALID",
      "PACKAGE_LICENSE_EXPIRED",
    ] as const) {
      expect(ERROR_CODES).toContain(code);
    }
  });

  it("V114: PackageImportCard displays signature badge, Locked Paid App badge, and license token input when requiresLicense=true", async () => {
    const user = userEvent.setup();
    const planMock = vi.spyOn(packagesApi, "planAppPackage").mockResolvedValue(
      PackagePlanResponseSchema.parse({
        mode: "install",
        appApiName: "paid_crm",
        appLabel: "Paid CRM",
        incomingVersion: "1.0.0",
        currentVersion: null,
        versionComparison: null,
        checksumSha256: "abc123",
        signatureStatus: "verified",
        locked: true,
        requiresLicense: true,
        publisher: "Acme Publisher",
        keyId: "pub_test_1",
        licenseStatus: "missing",
        blockers: [
          {
            code: "PACKAGE_LICENSE_REQUIRED",
            message: "License required",
            target: "paid_crm",
          },
        ],
        warnings: [],
        modelPlans: [],
        itemCounts: {
          models: 1,
          sequences: 0,
          workflows: 0,
          rules: 0,
          scripts: 1,
          actions: 0,
          wizards: 0,
          printTemplates: 0,
          dashboards: 0,
          schedules: 0,
          permissions: 0,
        },
        hasPermissions: false,
      }),
    );

    render(wrap(<PackageImportCard />));

    const fileInput = screen.getByLabelText(/package file/i);
    const file = new File([JSON.stringify(signedSamplePkg)], "paid_crm.smapp", {
      type: "application/json",
    });
    await user.upload(fileInput, file);

    await waitFor(() => {
      expect(planMock).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByTestId("signature-status-badge")).toHaveTextContent(/verified/i);
    expect(screen.getByTestId("locked-paid-app-badge")).toHaveTextContent(/locked paid app/i);
    expect(screen.getByTestId("license-token-input")).toBeInTheDocument();
  });

  it("V115: PackageLicensesCard renders role=region table and installs/removes offline licenses", async () => {
    const user = userEvent.setup();
    const upsertMock = vi.spyOn(packagesApi, "upsertAppLicense").mockResolvedValue({
      id: "lic_1",
      appId: "app_1",
      appApiName: "paid_crm",
      keyId: "pub_test_1",
      licensee: "Cairo Traders",
      expiresAt: null,
      maxCompanies: 5,
      status: "valid",
      installedBy: "admin",
      updatedAt: "2026-12-03T00:00:00.000Z",
    });
    const deleteMock = vi.spyOn(packagesApi, "deleteAppLicense").mockResolvedValue(undefined);
    const onChanged = vi.fn();

    render(
      wrap(
        <PackageLicensesCard
          apps={[{ id: "app_1", apiName: "paid_crm", label: "Paid CRM" }]}
          licenses={[
            {
              id: "lic_1",
              appId: "app_1",
              appApiName: "paid_crm",
              keyId: "pub_test_1",
              licensee: "Cairo Traders",
              expiresAt: null,
              maxCompanies: 5,
              status: "valid",
              installedBy: "admin",
              updatedAt: "2026-12-03T00:00:00.000Z",
            },
          ]}
          onChanged={onChanged}
        />,
      ),
    );

    const region = screen.getByRole("region", { name: /installed offline licenses/i });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(screen.getByText("Cairo Traders")).toBeInTheDocument();

    const tokenInput = screen.getByTestId("licenses-card-token-input");
    const validToken = {
      formatVersion: 1,
      appApiName: "paid_crm",
      licensee: "Cairo Traders",
      issuedAt: "2026-12-03T00:00:00.000Z",
      keyId: "pub_test_1",
      signatureBase64: "AAAA",
    };
    await user.click(tokenInput);
    await user.paste(JSON.stringify(validToken));
    await user.click(screen.getByRole("button", { name: /install \/ renew license/i }));

    await waitFor(() => {
      expect(upsertMock).toHaveBeenCalledTimes(1);
    });
    expect(onChanged).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /remove license for paid_crm/i }));
    await waitFor(() => {
      expect(deleteMock).toHaveBeenCalledWith("app_1");
    });
  });

  it("V116: Builder read-only guards disable vendor-managed edits while keeping additive controls enabled, plus 100% EN/AR key parity", async () => {
    vi.spyOn(rulesApi, "listRules").mockResolvedValue({
      data: [
        {
          id: "rule_vendor",
          appId: "app_1",
          modelId: "model_1",
          name: "vendor_rule",
          label: "Vendor Rule",
          kind: "validation",
          targetField: null,
          watchField: null,
          expression: "true",
          conditionExpr: null,
          message: "err",
          uiEffect: null,
          packageManaged: true,
          enabled: true,
          revision: 1,
          createdBy: null,
          updatedBy: null,
          createdAt: "2026-12-03T00:00:00.000Z",
          updatedAt: "2026-12-03T00:00:00.000Z",
        },
      ],
      paging: { limit: 100, offset: 0, total: 1 },
    });

    render(wrap(<ModelRulesCard modelId="model_1" fields={[]} />));

    await waitFor(() => {
      expect(screen.getByTestId("edit-rule-vendor_rule")).toBeDisabled();
    });
    expect(screen.getByTestId("delete-rule-vendor_rule")).toBeDisabled();
    expect(screen.getByTestId("toggle-rule-vendor_rule")).toBeDisabled();
    expect(screen.getByTestId("new-rule-btn")).toBeEnabled();

    // 100% EN / AR key parity
    const enKeys = collectKeys(en as unknown as Record<string, unknown>);
    const arKeys = collectKeys(ar as unknown as Record<string, unknown>);
    expect(enKeys).toEqual(arKeys);
  });
});
