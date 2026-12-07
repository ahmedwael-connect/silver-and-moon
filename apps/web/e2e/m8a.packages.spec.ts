import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m8a-admin-${runTag}@example.com`;
const password = "m8a-strong-password-123";
let sourceAppApi = "";
let importedAppApi = "";

let mainCompanyId = "";
let exportedJsonText = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M8a App Packaging & Upgrades E2E Gate (M79-M82)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);
    const uniqueSuffix =
      `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(-8);
    sourceAppApi = `m8a_src_${uniqueSuffix}`;
    importedAppApi = `m8a_imp_${uniqueSuffix}`;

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
        displayName: "M8a Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: sourceAppApi, label: "M8a Source App" },
    });
    expect(appRes.ok()).toBe(true);
    const { id: appId } = (await appRes.json()) as { id: string };

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "note",
        label: "Note",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(modelRes.ok()).toBe(true);
  });

  test("M79: Admin exports an app from /builder/packages as .smapp JSON", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto("/builder/packages");

    await expect(page.getByRole("heading", { name: "App packages" })).toBeVisible();

    const appSelect = page.getByLabel("Application");
    const sourceOption = appSelect.locator("option", { hasText: sourceAppApi });
    const sourceValue = await sourceOption.getAttribute("value");
    expect(sourceValue).toBeTruthy();
    await appSelect.selectOption(sourceValue ?? "");

    await page.getByLabel("Version (semver)").fill("1.0.0");

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export .smapp" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`${sourceAppApi}-1.0.0.smapp`);

    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    exportedJsonText = fs.readFileSync(downloadPath ?? "", "utf8");
    const parsed = JSON.parse(exportedJsonText) as {
      formatVersion: number;
      manifest: { apiName: string; version: string };
    };
    expect(parsed.formatVersion).toBe(1);
    expect(parsed.manifest.apiName).toBe(sourceAppApi);
    expect(parsed.manifest.version).toBe("1.0.0");
  });

  test("M80: Admin imports .smapp as a new app, inspects dry-run plan, applies install, and creates runtime record", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/builder/packages");

    const pkg = JSON.parse(exportedJsonText) as {
      manifest: { apiName: string; label: string; version: string };
      models: Array<{ apiName: string }>;
    };
    const installPkg = {
      ...pkg,
      manifest: {
        ...pkg.manifest,
        apiName: importedAppApi,
        label: "M8a Imported App",
      },
    };

    const fileInput = page.getByLabel("Package file (.smapp)");
    await fileInput.setInputFiles({
      name: `${importedAppApi}-1.0.0.smapp`,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(installPkg), "utf8"),
    });

    await expect(page.getByText(`M8a Imported App (${importedAppApi})`)).toBeVisible();
    await expect(page.getByText("Plan is clean and ready to apply.")).toBeVisible();

    await page.getByRole("button", { name: "Apply package" }).click();
    await expect(page.getByText(`Applied ${importedAppApi} v1.0.0.`)).toBeVisible();

    // Verify runtime works on the newly installed app
    await page.goto(`/c/MAIN/apps/${importedAppApi}/note/new`);
    await page.getByLabel("Title").fill("Imported Note 1");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Edit Note" })).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue("Imported Note 1");
  });

  test("M81: Admin upgrades app with v1.1.0 package preserving customer-added field and views history", async ({
    page,
    request,
  }) => {
    // Customer adds a custom field `custom_tag` via Meta API
    const overviewRes = await request.get(`${API_BASE}/meta/overview`, {
      headers: DEV_HEADERS,
    });
    expect(overviewRes.ok()).toBe(true);
    const overview = (await overviewRes.json()) as {
      apps: Array<{ id: string; apiName: string; models: Array<{ id: string; apiName: string }> }>;
    };
    const impApp = overview.apps.find((a) => a.apiName === importedAppApi);
    const noteModel = impApp?.models.find((m) => m.apiName === "note");
    expect(noteModel).toBeTruthy();

    const modelDetailRes = await request.get(`${API_BASE}/meta/models/${noteModel?.id ?? ""}`, {
      headers: DEV_HEADERS,
    });
    const modelDetail = (await modelDetailRes.json()) as {
      apiName: string;
      label: string;
      fields: Array<{
        id: string;
        apiName: string;
        label: string;
        type: string;
        required: boolean;
        unique: boolean;
        config: Record<string, unknown>;
      }>;
    };

    const specWithCustom = {
      apiName: modelDetail.apiName,
      label: modelDetail.label,
      fields: [
        ...modelDetail.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "cust_tag_1",
          apiName: "custom_tag",
          label: "Custom Tag",
          type: "text",
          required: false,
          unique: false,
          config: {},
        },
      ],
    };

    const planRes = await request.post(`${API_BASE}/meta/models/${noteModel?.id ?? ""}/plan`, {
      headers: DEV_HEADERS,
      data: specWithCustom,
    });
    const m2Plan = (await planRes.json()) as { planHash: string };
    const applyM2Res = await request.post(`${API_BASE}/meta/models/${noteModel?.id ?? ""}/apply`, {
      headers: DEV_HEADERS,
      data: { desiredSpec: specWithCustom, planHash: m2Plan.planHash },
    });
    expect(applyM2Res.ok()).toBe(true);

    // Upgrade via UI to v1.1.0 with `priority` field
    await loginAsAdmin(page);
    await page.goto("/builder/packages");

    const basePkg = JSON.parse(exportedJsonText) as {
      manifest: { apiName: string; label: string; version: string };
      models: Array<{
        apiName: string;
        label: string;
        scope: string;
        fields: Array<Record<string, unknown>>;
        indexes: unknown[];
      }>;
    };
    const upgradePkg = {
      ...basePkg,
      manifest: {
        ...basePkg.manifest,
        apiName: importedAppApi,
        label: "M8a Imported App",
        version: "1.1.0",
      },
      models: basePkg.models.map((m) =>
        m.apiName === "note"
          ? {
              ...m,
              fields: [
                ...m.fields,
                {
                  apiName: "priority",
                  label: "Priority",
                  type: "number",
                  required: false,
                  unique: false,
                  config: {},
                },
              ],
            }
          : m,
      ),
    };

    await page.getByLabel("Package file (.smapp)").setInputFiles({
      name: `${importedAppApi}-1.1.0.smapp`,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(upgradePkg), "utf8"),
    });

    await expect(page.getByText("Version 1.0.0 → 1.1.0")).toBeVisible();
    await page.getByRole("button", { name: "Apply package" }).click();
    await expect(page.getByText(`Applied ${importedAppApi} v1.1.0.`)).toBeVisible();

    // History table shows the upgrade
    const historyRegion = page.getByRole("region", { name: "Package install history table" });
    await expect(
      historyRegion.locator("tr", { hasText: importedAppApi }).getByText("1.0.0 → 1.1.0"),
    ).toBeVisible();

    // Verify custom_tag was preserved and priority was added
    const afterRes = await request.get(`${API_BASE}/meta/models/${noteModel?.id ?? ""}`, {
      headers: DEV_HEADERS,
    });
    const afterDetail = (await afterRes.json()) as { fields: Array<{ apiName: string }> };
    const names = afterDetail.fields.map((f) => f.apiName);
    expect(names).toContain("custom_tag");
    expect(names).toContain("priority");
  });

  test("M82: @axe-core/playwright WCAG AA passes on /builder/packages in EN LTR and AR RTL", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/builder/packages");
    await expect(page.getByRole("heading", { name: "App packages" })).toBeVisible();

    const enResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(enResults.violations).toEqual([]);

    // Switch to Arabic RTL
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "حزم التطبيقات" })).toBeVisible();

    const arResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(arResults.violations).toEqual([]);
  });
});
