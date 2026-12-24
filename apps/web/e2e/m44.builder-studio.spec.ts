import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let adminEmail = "";
const adminPassword = "m44-e2e-password-123";
let appId = "";
let appApi = "";
let modelApi = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M44 Split-Screen Builder Studio, Field Presets & Quick-Duplicate (M182–M185)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    const runTag = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
    adminEmail = `m44-e2e-${runTag}@example.com`;
    appApi = `m44_${runTag}`;
    modelApi = `customer_${runTag}`;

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
        displayName: "M44 Admin",
        roles: ["admin"],
        companyIds: mainCompany ? [mainCompany.id] : [],
      },
    });
    expect(userRes.status()).toBe(201);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: `M44 App ${runTag}` },
    });
    expect(appRes.status()).toBe(201);
    const appBody = (await appRes.json()) as { data: { id: string } };
    appId = appBody.data.id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Customer",
        scope: "company",
        fields: [
          {
            apiName: "name",
            label: "Customer Name",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(modelRes.status()).toBe(201);
  });

  test("M182: Open Model Detail in Split-Screen Studio, switch Form / List / Sandbox preview modes, toggle preview pane", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);

    await expect(page.getByTestId("builder-split-studio")).toBeVisible();
    await expect(page.getByTestId("split-studio-preview-pane")).toBeVisible();
    await expect(page.getByTestId("preview-field-name")).toBeVisible();

    await page.getByTestId("preview-mode-list").click();
    await expect(page.getByText("Sample records preview")).toBeVisible();

    await page.getByTestId("preview-mode-sandbox").click();
    await expect(page.getByTestId("sandbox-display-title")).toBeVisible();

    await page.getByTestId("preview-mode-form").click();
    await expect(page.getByTestId("preview-field-name")).toBeVisible();

    const toggleBtn = page.getByTestId("toggle-preview-pane-btn");
    await toggleBtn.click();
    await expect(page.getByTestId("split-studio-preview-pane")).toHaveCount(0);
    await toggleBtn.click();
    await expect(page.getByTestId("split-studio-preview-pane")).toBeVisible();
  });

  test("M183: Insert Address Block preset and duplicate a field, verify preview updates live", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-insert-preset-btn").click();
    await expect(page.getByTestId("field-presets-dialog")).toBeVisible();
    await page.getByTestId("insert-preset-address_block").click();

    await expect(page.getByTestId("structure-field-row-street")).toBeVisible();
    await expect(page.getByTestId("structure-field-row-city")).toBeVisible();
    await expect(page.getByTestId("preview-field-street")).toBeVisible();
    await expect(page.getByTestId("preview-field-postal_code")).toBeVisible();

    await page.getByTestId("field-duplicate-name").click();
    await expect(page.getByTestId("structure-field-row-name_copy")).toBeVisible();
    await expect(page.getByTestId("preview-field-name_copy")).toBeVisible();
  });

  test("M184: Save preset & duplicated fields via plan apply and verify on live Record Form Sheet", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-insert-preset-btn").click();
    await page.getByTestId("insert-preset-address_block").click();
    await page.getByTestId("field-duplicate-name").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toHaveCount(0);

    await page.getByTestId("open-in-app-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/${modelApi}`));
    await page.getByTestId("new-record-btn").click();
    await expect(page.getByLabel("Street")).toBeVisible();
    await expect(page.getByLabel("Customer Name (Copy)")).toBeVisible();
  });

  test("M185: WCAG AA Accessibility for Split-Screen Studio & Field Presets dialog in EN LTR & AR RTL", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);

    await expect(page.getByTestId("builder-split-studio")).toBeVisible();
    const ltrStudioAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(ltrStudioAxe.violations).toEqual([]);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-insert-preset-btn").click();
    await expect(page.getByTestId("field-presets-dialog")).toBeVisible();
    const ltrDialogAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(ltrDialogAxe.violations).toEqual([]);
    await page.keyboard.press("Escape");

    // Switch to Arabic RTL
    await page.evaluate(() => {
      window.localStorage.setItem("erp.locale", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const rtlStudioAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(rtlStudioAxe.violations).toEqual([]);
  });
});
