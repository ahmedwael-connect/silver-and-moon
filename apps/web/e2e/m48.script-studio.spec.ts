import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let adminEmail = "";
const adminPassword = "m48-e2e-password-123";
let appId = "";
let appApi = "";
let modelId = "";
let modelApi = "";
let scriptId = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M48 LunarScript Studio (M190–M193)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    const runTag = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
    adminEmail = `m48-e2e-${runTag}@example.com`;
    appApi = `m48_${runTag}`;
    modelApi = `order_${runTag}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.status()).toBe(200);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN") ?? companiesBody.data[0];
    expect(mainCompany).toBeDefined();

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        password: adminPassword,
        displayName: "M48 Admin",
        roles: ["admin"],
        companyIds: mainCompany ? [mainCompany.id] : [],
      },
    });
    expect(userRes.status()).toBe(201);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: `M48 App ${runTag}` },
    });
    expect(appRes.status()).toBe(201);
    const appBody = (await appRes.json()) as { data: { id: string } };
    appId = appBody.data.id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Order",
        scope: "company",
        fields: [
          {
            apiName: "reference",
            label: "Reference",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
          {
            apiName: "total",
            label: "Total",
            type: "decimal",
            required: false,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(modelRes.status()).toBe(201);
    const modelBody = (await modelRes.json()) as { data: { id: string } };
    modelId = modelBody.data.id;

    const recordRes = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: {
        ...DEV_HEADERS,
        "x-company-id": mainCompany?.id ?? "",
      },
      data: { reference: "SO-M48-100", total: "250.00" },
    });
    expect(recordRes.status()).toBe(201);

    const scriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        name: `m48_studio_${runTag}`,
        label: "M48 LunarScript Studio Test",
        trigger: "before_update",
        enabled: true,
        sourceTs: [
          "const amount = Number(ctx.record.total ?? 0);",
          'ui.readonly("total").toast("Checked", "info");',
          "return { ...ctx.record, total: (amount + 10).toFixed(2) };",
        ].join("\n"),
      },
    });
    expect(scriptRes.status()).toBe(201);
    const scriptBody = (await scriptRes.json()) as { data: { id: string } };
    scriptId = scriptBody.data.id;
  });

  test("M190: Open model script in /builder/scripts/:id, open Recipe Palette, filter recipes, and insert a LunarScript v4 recipe", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/scripts/${scriptId}`);

    await expect(page.getByTestId("toggle-recipes-btn")).toBeVisible();
    await page.getByTestId("toggle-recipes-btn").click();
    await expect(page.getByTestId("script-recipe-palette")).toBeVisible();

    await page.getByTestId("recipe-category-documents").click();
    await expect(page.getByTestId("recipe-card-render-pdf-attachment")).toBeVisible();

    await page.getByTestId("recipe-insert-render-pdf-attachment").click();
    await expect(page.getByTestId("monaco-editor-container")).toBeVisible();
  });

  test("M191: Use Auto-fill from Schema in Dry-Run Debugger, run LunarScript v4 dry-run, and verify Before -> After diff and UI overrides", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/scripts/${scriptId}`);

    await expect(page.getByTestId("script-test-autofill-btn")).toBeVisible();
    await page.getByTestId("script-test-autofill-btn").click();

    await page.getByRole("button", { name: /Run test/i }).click();
    await expect(page.getByTestId("script-test-result")).toBeVisible();
    await expect(page.getByTestId("script-test-diff-table")).toBeVisible();
    await expect(page.getByTestId("script-test-field-overrides")).toBeVisible();
  });

  test("M192: Use Load Real Record to load an existing record and inspect session run history across 2 runs", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/scripts/${scriptId}`);

    await page.getByTestId("script-test-autofill-btn").click();
    await page.getByRole("button", { name: /Run test/i }).click();
    await expect(page.getByTestId("script-test-history-item-0")).toBeVisible();

    const recordSelect = page.getByTestId("script-test-load-record-select");
    await expect(recordSelect).toBeEnabled();
    await recordSelect.selectOption({ index: 1 });

    await page.getByRole("button", { name: /Run test/i }).click();
    await expect(page.getByTestId("script-test-history-item-1")).toBeVisible();
  });

  test("M193: WCAG AA Accessibility for Script Studio with Recipe Palette and Dry-Run Debugger in EN LTR and AR RTL", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/scripts/${scriptId}`);
    await page.getByTestId("toggle-recipes-btn").click();
    await expect(page.getByTestId("script-recipe-palette")).toBeVisible();

    const enScan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(enScan.violations).toEqual([]);

    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
      document.documentElement.lang = "ar";
    });
    const arScan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(arScan.violations).toEqual([]);
  });
});
