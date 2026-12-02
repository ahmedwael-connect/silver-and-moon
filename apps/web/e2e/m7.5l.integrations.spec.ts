import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75l-admin-${runTag}@example.com`;
const password = "m75l-strong-password-123";
const appApi = `m75l_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "ticket";

let mainCompanyId = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5l Integrations E2E Gate (M75-M78)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);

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
        displayName: "M7.5l Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5l Support" },
    });
    expect(appRes.ok()).toBe(true);
    const { id: appId } = (await appRes.json()) as { id: string };

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Ticket",
        scope: "company",
        fields: [{ apiName: "subject", label: "Subject", type: "text", required: true }],
      },
    });
    expect(modelRes.ok()).toBe(true);
  });

  test("M75: Admin creates API key, verifies it against Data API, and revokes it", async ({
    page,
    request,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/settings/integrations");

    await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible();
    await page.getByRole("button", { name: "Create API Key" }).click();

    await page.getByLabel("Key Name").fill(`E2E Key ${runTag}`);
    await page.getByRole("button", { name: "Create", exact: true }).click();

    const revealedCode = page.getByTestId("revealed-api-key");
    await expect(revealedCode).toBeVisible();
    const plainKey = (await revealedCode.textContent()) ?? "";
    expect(plainKey.startsWith("smk_")).toBe(true);

    await page.getByRole("button", { name: "Done" }).click();
    await expect(revealedCode).not.toBeVisible();

    // Verify API key works against Data API
    const apiRes = await request.get(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: {
        Authorization: `Bearer ${plainKey}`,
        "X-Company-Id": mainCompanyId,
      },
    });
    expect(apiRes.status()).toBe(200);

    // Revoke key in UI
    const row = page.locator("tr", { hasText: `E2E Key ${runTag}` });
    await row.getByRole("button", { name: "Revoke" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Revoke" }).click();
    await expect(row.getByText("Revoked")).toBeVisible();

    // Verify revoked key is rejected
    const revokedRes = await request.get(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: {
        Authorization: `Bearer ${plainKey}`,
        "X-Company-Id": mainCompanyId,
      },
    });
    expect(revokedRes.status()).toBe(401);
  });

  test("M76: Admin creates webhook, rotates secret, triggers test delivery, and deletes webhook", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/settings/integrations");

    await page.getByRole("tab", { name: "Webhooks" }).click();
    await page.getByRole("button", { name: "Create Webhook" }).click();

    const whName = `e2e_hook_${runTag.replace(/[^a-z0-9]/g, "").slice(-6)}`;
    await page.getByLabel("API Name").fill(whName);
    await page.getByLabel("Label").fill(`E2E Hook ${runTag}`);
    await page.getByLabel("Endpoint URL").fill("https://hooks.example.com/e2e");
    await page.getByRole("button", { name: "Save" }).click();

    const secretEl = page.getByTestId("revealed-webhook-secret");
    await expect(secretEl).toBeVisible();
    const initialSecret = (await secretEl.textContent()) ?? "";
    expect(initialSecret.length).toBeGreaterThanOrEqual(32);
    await page.getByRole("button", { name: "Done" }).click();

    const hookCard = page.locator("div.rounded-lg", { hasText: `E2E Hook ${runTag}` }).first();

    // Rotate secret
    await hookCard.getByRole("button", { name: "Rotate Secret" }).click();
    await expect(secretEl).toBeVisible();
    const rotatedSecret = (await secretEl.textContent()) ?? "";
    expect(rotatedSecret).not.toBe(initialSecret);
    await page.getByRole("button", { name: "Done" }).click();

    // Trigger test delivery
    await hookCard.getByRole("button", { name: "Test" }).click();
    await expect(page.getByRole("status")).toContainText("Test delivery enqueued");

    // Delete webhook
    await hookCard.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();
    await expect(page.getByText(`E2E Hook ${runTag}`, { exact: true })).not.toBeVisible();
  });

  test("M77: Admin searches OpenAPI Docs tab and downloads openapi.json", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto("/settings/integrations");

    await page.getByRole("tab", { name: "OpenAPI Docs" }).click();
    await expect(page.getByText(`/data/${appApi}/${modelApi}`).first()).toBeVisible();

    await page.getByPlaceholder(/Search endpoints/i).fill(modelApi);
    await expect(page.getByText(`/data/${appApi}/${modelApi}`).first()).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download openapi.json" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("openapi.json");
  });

  test("M78: axe-core WCAG AA passes on /settings/integrations in English LTR & Arabic RTL", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await loginAsAdmin(page);
    await page.goto("/settings/integrations");
    await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible();

    const enApiKeysAxe = await new AxeBuilder({ page }).analyze();
    expect(enApiKeysAxe.violations).toEqual([]);

    const webhooksTab = page.getByRole("tab", { name: "Webhooks" });
    await webhooksTab.click();
    await expect(webhooksTab).toHaveAttribute("aria-selected", "true");
    const enWebhooksAxe = await new AxeBuilder({ page }).analyze();
    expect(enWebhooksAxe.violations).toEqual([]);

    const openApiTab = page.getByRole("tab", { name: "OpenAPI Docs" });
    await openApiTab.click();
    await expect(openApiTab).toHaveAttribute("aria-selected", "true");
    const enOpenApiAxe = await new AxeBuilder({ page }).analyze();
    expect(enOpenApiAxe.violations).toEqual([]);

    // Switch to Arabic RTL
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const arAxe = await new AxeBuilder({ page }).analyze();
    expect(arAxe.violations).toEqual([]);
  });
});
