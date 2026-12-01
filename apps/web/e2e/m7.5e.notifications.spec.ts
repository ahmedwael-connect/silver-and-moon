import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75e-admin-${runTag}@example.com`;
const password = "m75e-strong-password-123";
const appApi = `m75e_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "ticket_item";

let mainCompanyId = "";
let adminUserId = "";
let appId = "";
let modelId = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5e Notifications E2E Gate (M47-M50)", () => {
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
        displayName: "M7.5e Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);
    adminUserId = ((await adminRes.json()) as { data: { id: string } }).data.id;

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5e E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Ticket Item",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(modelRes.ok()).toBe(true);
    modelId = ((await modelRes.json()) as { id: string }).id;

    const scriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        name: "e2e_notify_after_create",
        label: "E2E Notify After Create",
        trigger: "after_create",
        enabled: true,
        sourceTs: `
          notify.send({
            userId: "${adminUserId}",
            title: "Ticket Created",
            body: "Item: " + String(ctx.record.title),
            variant: "success",
            linkPath: "/c/MAIN/apps/${appApi}/${modelApi}/" + String(ctx.record.id)
          });
        `,
      },
    });
    expect(scriptRes.ok()).toBe(true);
  });

  test("M47: Script notify.send on record create populates header NotificationBell unread badge and popover", async ({
    page,
    request,
  }) => {
    for (const title of ["Alpha Ticket", "Beta Ticket"]) {
      const createRes = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
        headers: {
          ...DEV_HEADERS,
          "x-company-id": mainCompanyId,
        },
        data: { title },
      });
      expect(createRes.status()).toBe(201);
    }

    await loginAsAdmin(page);

    const badge = page.getByTestId("notification-unread-badge");
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText("2");

    await page.getByTestId("notification-bell-trigger").click();
    const popover = page.getByTestId("notification-popover");
    await expect(popover).toBeVisible();
    await expect(popover.getByText("Item: Alpha Ticket")).toBeVisible();
    await expect(popover.getByText("Item: Beta Ticket")).toBeVisible();
  });

  test("M48: Notification mark-as-read, mark-all-as-read, and safe linkPath navigation in NotificationBell", async ({
    page,
    request,
  }) => {
    await loginAsAdmin(page);

    await page.getByTestId("notification-bell-trigger").click();
    const popover = page.getByTestId("notification-popover");
    await expect(popover).toBeVisible();

    // Mark first unread notification as read
    const markReadBtn = popover.locator('[data-testid^="notification-mark-read-"]').first();
    await expect(markReadBtn).toBeVisible();
    await markReadBtn.click();

    await expect(page.getByTestId("notification-unread-badge")).toHaveText("1");

    // Mark all as read
    await page.getByTestId("notification-mark-all-read").click();
    await expect(page.getByTestId("notification-unread-badge")).toHaveCount(0);

    // Create a 3rd record and test safe linkPath navigation
    const createRes = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: {
        ...DEV_HEADERS,
        "x-company-id": mainCompanyId,
      },
      data: { title: "Gamma Ticket" },
    });
    expect(createRes.status()).toBe(201);
    const createdId = ((await createRes.json()) as { data: { id: string } }).data.id;

    // Reload or wait for focus refetch to see the new notification
    await page.reload();
    await expect(page.getByTestId("notification-unread-badge")).toHaveText("1");
    await page.getByTestId("notification-bell-trigger").click();
    const openLink = page
      .getByTestId("notification-popover")
      .locator('[data-testid^="notification-open-"]')
      .first();
    await openLink.click();

    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/${modelApi}/${createdId}`));
  });

  test("M49: Settings -> Notifications displays SMTP status and sends test email", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/settings/notifications");

    await expect(page.getByTestId("smtp-configured-badge")).toBeVisible();
    await expect(page.getByText("Silver & Moon <noreply@localhost>")).toBeVisible();

    await page.getByTestId("test-email-to").fill("owner@example.com");
    await page.getByTestId("test-email-subject").fill("M7.5e E2E Test");
    await page.getByTestId("test-email-text").fill("Hello from E2E");
    await page.getByTestId("test-email-submit").click();

    await expect(page.getByTestId("test-email-result")).toBeVisible();
  });

  test("M50: NotificationBell popover & Settings -> Notifications pass axe-core WCAG AA in English LTR and Arabic RTL", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    // English LTR: NotificationBell popover
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await page.getByTestId("notification-bell-trigger").click();
    await expect(page.getByTestId("notification-popover")).toBeVisible();
    const ltrBellAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(ltrBellAxe.violations).toEqual([]);

    // English LTR: Settings -> Notifications
    await page.goto("/settings/notifications");
    await expect(page.getByTestId("smtp-configured-badge")).toBeVisible();
    const ltrSettingsAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(ltrSettingsAxe.violations).toEqual([]);

    // Switch to Arabic RTL
    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const rtlSettingsAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(rtlSettingsAxe.violations).toEqual([]);

    await page.goto("/c/MAIN");
    await page.getByTestId("notification-bell-trigger").click();
    await expect(page.getByTestId("notification-popover")).toBeVisible();
    const rtlBellAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(rtlBellAxe.violations).toEqual([]);

    // Switch back to English LTR
    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  });
});
