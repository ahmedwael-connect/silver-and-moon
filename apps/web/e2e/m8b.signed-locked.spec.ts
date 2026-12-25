import crypto from "node:crypto";
import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import {
  canonicalizeSmappJson,
  getSmappLicenseSigningPayload,
  getSmappSigningPayload,
  SMAPP_FORMAT_VERSION,
  SMAPP_LICENSE_FORMAT_VERSION,
  type SmappLicenseToken,
  type SmappPackage,
} from "@erp/shared";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const E2E_KEY_ID = "pub_e2e_f0281bcd";
const E2E_PUBLISHER = "Silver & Moon E2E";
const E2E_PRIVATE_KEY_PEM =
  "-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIPgAnFYVQ08OKR7+ELbjroMtRtxRLpILYq6I1Q2yQU3u\n-----END PRIVATE KEY-----\n";

function signE2ePackage(pkg: SmappPackage): SmappPackage {
  const sigMeta = {
    algorithm: "ed25519" as const,
    keyId: E2E_KEY_ID,
    publisher: E2E_PUBLISHER,
    signedAt: "2026-12-03T00:00:00.000Z",
    locked: true,
    requiresLicense: true,
  };
  const payload = getSmappSigningPayload({
    ...pkg,
    signature: {
      ...sigMeta,
      signatureBase64: "",
    },
  });
  const signatureBase64 = crypto
    .sign(null, Buffer.from(payload, "utf8"), E2E_PRIVATE_KEY_PEM)
    .toString("base64");
  return {
    ...pkg,
    signature: {
      ...sigMeta,
      signatureBase64,
    },
  };
}

function signE2eLicense(appApiName: string, licensee: string): SmappLicenseToken {
  const payload = {
    formatVersion: SMAPP_LICENSE_FORMAT_VERSION,
    appApiName,
    licensee,
    issuedAt: "2026-12-03T00:00:00.000Z",
    expiresAt: "2030-01-01T00:00:00.000Z",
    maxCompanies: 500,
  };
  const signingPayload = getSmappLicenseSigningPayload(payload);
  const signatureBase64 = crypto
    .sign(null, Buffer.from(signingPayload, "utf8"), E2E_PRIVATE_KEY_PEM)
    .toString("base64");
  return {
    ...payload,
    keyId: E2E_KEY_ID,
    signatureBase64,
  };
}

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m8b-admin-${runTag}@example.com`;
const password = "m8b-strong-password-123";
let paidAppApi = "";
let mainCompanyId = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M8b Signed & Locked Paid Apps & Offline Licenses E2E Gate (M83-M86)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);
    const uniqueSuffix =
      `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(-8);
    paidAppApi = `m8b_paid_${uniqueSuffix}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.ok()).toBe(true);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const main = companiesBody.data.find((c) => c.code === "MAIN");
    expect(main).toBeTruthy();
    mainCompanyId = main?.id ?? "";

    const adminRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M8b Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);
  });

  test("M83: Admin uploads signed locked .smapp, verifies Verified & Locked Paid App badges, enters license token, and installs app", async ({
    page,
  }, testInfo) => {
    await loginAsAdmin(page);
    await page.goto("/builder/packages");
    await expect(page.getByRole("heading", { name: "App packages" })).toBeVisible();

    const basePkg: SmappPackage = {
      formatVersion: SMAPP_FORMAT_VERSION,
      manifest: {
        apiName: paidAppApi,
        label: "Paid Suite",
        version: "1.0.0",
        description: "Signed locked paid app",
        author: E2E_PUBLISHER,
        exportedAt: "2026-12-03T00:00:00.000Z",
        dependencies: [],
      },
      models: [
        {
          apiName: "voucher",
          label: "Voucher",
          scope: "shared",
          fields: [
            {
              apiName: "code",
              label: "Code",
              type: "text",
              required: true,
              unique: true,
              config: {},
            },
          ],
          settings: {
            displayFieldApiName: "code",
            defaultColumnApiNames: ["code"],
          },
          indexes: [],
        },
      ],
      sequences: [],
      workflows: [],
      rules: [
        {
          modelApiName: "voucher",
          name: "vendor_code_check",
          label: "Vendor Code Check",
          kind: "validation",
          expression: 'code != ""',
          message: "Code required",
          enabled: true,
        },
      ],
      scripts: [],
      actions: [],
      wizards: [],
      printTemplates: [],
      dashboards: [],
      schedules: [],
    };

    const signedPkg = signE2ePackage(basePkg);
    const pkgPath = testInfo.outputPath(`${paidAppApi}.smapp`);
    fs.writeFileSync(pkgPath, canonicalizeSmappJson(signedPkg), "utf8");

    await page.locator("#pkg-import-file").setInputFiles(pkgPath);

    await expect(page.getByTestId("signature-status-badge")).toHaveText(/Verified/);
    await expect(page.getByTestId("locked-paid-app-badge")).toHaveText(/Locked Paid App/);
    await expect(page.getByTestId("license-status-badge")).toHaveText(/License Missing/);

    const applyBtn = page.getByRole("button", { name: "Apply package" });
    await expect(applyBtn).toBeDisabled();

    // Enter valid offline license token & verify
    const licToken = signE2eLicense(paidAppApi, "Acme E2E Buyer");
    await page.getByTestId("license-token-input").fill(JSON.stringify(licToken));
    await page.getByRole("button", { name: "Verify license" }).click();

    await expect(page.getByTestId("license-status-badge")).toHaveText(/License Valid/);
    await expect(applyBtn).toBeEnabled();
    await applyBtn.click();

    await expect(page.getByText(new RegExp(`Applied ${paidAppApi} v1\\.0\\.0`))).toBeVisible();
  });

  test("M84: Admin inspects locked app in Builder: vendor items show Locked/Vendor-managed & read-only, while additive customer field & rule creation works", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/builder");
    await expect(page.getByTestId(`app-locked-badge-${paidAppApi}`)).toBeVisible();

    await page.getByTestId(`app-card-${paidAppApi}`).click();
    await expect(page.getByTestId("app-locked-badge")).toBeVisible();
    await expect(page.getByTestId("rename-app-btn")).toBeDisabled();

    // Open vendor-managed model
    await page.getByRole("link", { name: /Voucher/ }).click();
    await expect(page.getByTestId("model-locked-badge")).toBeVisible();
    await expect(page.getByTestId("rename-model-btn")).toBeDisabled();
    await expect(page.getByTestId("archive-model-btn")).toBeDisabled();

    // Vendor-managed rule is disabled for edit/delete, while "+ New rule" works
    await page.getByTestId("model-workbench-tab-automation").click();
    await expect(page.getByTestId("edit-rule-vendor_code_check")).toBeDisabled();
    await expect(page.getByTestId("delete-rule-vendor_code_check")).toBeDisabled();
    await expect(page.getByTestId("new-rule-btn")).toBeEnabled();

    await page.getByTestId("new-rule-btn").click();
    await page.getByTestId("rule-label-input").fill("Customer Extra Rule");
    await page.getByTestId("rule-kind-select").selectOption("validation");
    await page.getByTestId("rule-expression-input").fill("true");
    await page.getByTestId("rule-message-input").fill("Customer rule");
    await page.getByTestId("rule-save-btn").click();
    await expect(page.getByText("Customer Extra Rule")).toBeVisible();
  });

  test("M85: Admin manages offline license on /builder/packages (view, renew, remove)", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/builder/packages");

    const licensesRegion = page.getByRole("region", { name: "Installed offline licenses table" });
    const licRow = licensesRegion.locator("tr", { hasText: paidAppApi });
    await expect(licRow.getByText("Acme E2E Buyer")).toBeVisible();

    // Renew license
    const renewedToken = signE2eLicense(paidAppApi, "Acme E2E Renewed");
    await page.locator("#pkg-license-app").selectOption({ label: `Paid Suite (${paidAppApi})` });
    await page.getByTestId("licenses-card-token-input").fill(JSON.stringify(renewedToken));
    await page.getByRole("button", { name: "Install / Renew license" }).click();

    await expect(licRow.getByText("Acme E2E Renewed")).toBeVisible();

    // Remove license
    await page.getByRole("button", { name: `Remove license for ${paidAppApi}` }).click();
    await expect(licRow).toHaveCount(0);
  });

  test("M86: @axe-core/playwright WCAG AA passes on /builder/packages & locked app Builder pages in EN LTR & AR RTL", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    for (const lang of ["en", "ar"] as const) {
      await page.addInitScript((l) => {
        window.localStorage.setItem("erp:lang", l);
      }, lang);

      await page.goto("/builder/packages");
      await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
      const pkgResults = await new AxeBuilder({ page }).analyze();
      expect(pkgResults.violations).toEqual([]);

      await page.goto(`/builder/apps/${paidAppApi}/models/voucher`);
      await expect(page.getByTestId("model-locked-badge")).toBeVisible();
      const modelResults = await new AxeBuilder({ page }).analyze();
      expect(modelResults.violations).toEqual([]);
    }
  });
});
