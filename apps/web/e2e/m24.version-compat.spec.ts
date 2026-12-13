import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const password = "m24-strong-password-123";

async function loginAsAdmin(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M24 Zero-Rewrite Version Compatibility Engine E2E Gate (M129–M132)", () => {
  let adminEmail = "";
  let legacyAppApi = "";
  let mainCompanyId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);
    const uniqueSuffix =
      `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(-8);
    adminEmail = `m24-admin-${uniqueSuffix}@example.com`;
    legacyAppApi = `m24_e2e_${uniqueSuffix}`;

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
        displayName: "M24 Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);
  });

  test("M129: Upload formatVersion 1 .smapp in /builder/packages, verify Auto-Migration banner, and apply", async ({
    page,
  }, testInfo) => {
    await loginAsAdmin(page, adminEmail);
    await page.goto("/builder/packages");
    await expect(page.getByRole("heading", { name: "App packages" })).toBeVisible();

    const v1Pkg = {
      formatVersion: 1,
      manifest: {
        apiName: legacyAppApi,
        label: "Legacy E2E App",
        version: "1.0.0",
        exportedAt: "2025-01-01T00:00:00.000Z",
        dependencies: [],
      },
      models: [
        {
          apiName: "customer",
          label: "Customer",
          scope: "company",
          fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
        },
        {
          apiName: "invoice",
          label: "Invoice",
          scope: "company",
          fields: [
            { apiName: "code", label: "Code", type: "text", required: true },
            {
              apiName: "customer_id",
              label: "Customer",
              type: "relation",
              required: false,
              relation: {
                targetAppApiName: legacyAppApi,
                targetModelApiName: "customer",
                onDelete: "restrict",
              },
            },
          ],
        },
      ],
      scripts: [
        {
          name: "invoice_before_create",
          label: "Invoice Before Create",
          trigger: "before_create",
          modelApiName: "invoice",
          sourceTs: `return { code: "LEGACY-" + (ctx.record.code || "001") };`,
          enabled: true,
        },
      ],
    };

    const pkgPath = testInfo.outputPath(`${legacyAppApi}-v1.smapp`);
    fs.writeFileSync(pkgPath, JSON.stringify(v1Pkg, null, 2), "utf8");

    await page.locator("#pkg-import-file").setInputFiles(pkgPath);

    const banner = page.getByTestId("compat-migration-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("v1");
    await expect(banner).toContainText("v2");
    await expect(banner).toContainText("SDK 1.5");

    const applyBtn = page.getByRole("button", { name: "Apply package" });
    await expect(applyBtn).toBeEnabled();
    await applyBtn.click();

    await expect(banner).not.toBeVisible();
  });

  test("M130: Upload .smapp with minPlatformVersion > PLATFORM_VERSION and verify PLATFORM_VERSION_TOO_OLD alert", async ({
    page,
  }, testInfo) => {
    await loginAsAdmin(page, adminEmail);
    await page.goto("/builder/packages");
    await expect(page.getByRole("heading", { name: "App packages" })).toBeVisible();

    const futurePkg = {
      formatVersion: 2,
      manifest: {
        apiName: `${legacyAppApi}_future`,
        label: "Future Platform App",
        version: "1.0.0",
        minPlatformVersion: "9.9.0",
        exportedAt: "2026-12-01T00:00:00.000Z",
        dependencies: [],
      },
      models: [],
    };

    const pkgPath = testInfo.outputPath(`${legacyAppApi}-future.smapp`);
    fs.writeFileSync(pkgPath, JSON.stringify(futurePkg, null, 2), "utf8");

    await page.locator("#pkg-import-file").setInputFiles(pkgPath);

    const alert = page.getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("newer Silver & Moon platform version");
  });

  test("M131: Trigger legacy shim notice, inspect AppCompatibilityCard on /builder/apps/:appApiName, clear notices & upgrade SDK to 2.0", async ({
    page,
    request,
  }) => {
    // Trigger legacy before_create plain-object return shim via Data API
    const createRes = await request.post(`${API_BASE}/data/${legacyAppApi}/invoice`, {
      headers: {
        ...DEV_HEADERS,
        "x-company-id": mainCompanyId,
      },
      data: { code: "INV1" },
    });
    expect(createRes.status()).toBe(201);
    const created = (await createRes.json()) as { data: { code: string } };
    expect(created.data.code).toBe("LEGACY-INV1");

    await loginAsAdmin(page, adminEmail);
    await page.goto(`/builder/apps/${legacyAppApi}`);

    const card = page.getByTestId("app-compatibility-card");
    await expect(card).toBeVisible();
    await expect(page.getByTestId("compat-status-badge")).toContainText("Deprecation Hints");
    await expect(page.getByTestId("compat-notices-list")).toContainText("SHIM_PLAIN_HOOK_RETURN");

    await page.getByTestId("clear-compat-notices-btn").click();
    await expect(page.getByTestId("compat-status-badge")).toContainText("Compat Shim");

    await page.getByTestId("upgrade-sdk-btn").click();
    await expect(page.getByTestId("compat-status-badge")).toContainText("Native v2.0");
    await expect(page.getByTestId("compat-sdk-version")).toContainText("2.0");
  });

  test("M132: EN LTR and AR RTL WCAG AA accessibility audit on /builder/packages and /builder/apps/:appApiName", async ({
    page,
  }) => {
    await loginAsAdmin(page, adminEmail);

    // EN LTR
    await page.goto("/builder/packages");
    await expect(page.getByRole("heading", { name: "App packages" })).toBeVisible();
    const enPackagesAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enPackagesAxe.violations).toEqual([]);

    await page.goto(`/builder/apps/${legacyAppApi}`);
    await expect(page.getByTestId("app-compatibility-card")).toBeVisible();
    const enBuilderAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enBuilderAxe.violations).toEqual([]);

    // Switch to Arabic RTL via localStorage + reload
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("app-compatibility-card")).toBeVisible();

    const arBuilderAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arBuilderAxe.violations).toEqual([]);

    // Restore EN for clean state
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "en");
    });
  });
});
