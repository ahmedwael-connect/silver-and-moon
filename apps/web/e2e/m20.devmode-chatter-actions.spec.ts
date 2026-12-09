import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let runTag = "";
let adminEmail = "";
let salesEmail = "";
const password = "m20-e2e-password-123";
let appApiName = "";
const modelApiName = "deal";

async function login(page: Page, email: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M20 Developer Mode, Action Menu & Chatter — E2E (M113–M116)", () => {
  let appId = "";
  let modelId = "";
  let recordId = "";
  let salesUserId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m20-admin-${runTag}@example.com`;
    salesEmail = `m20-sales-${runTag}@example.com`;
    appApiName = `m20_${runTag
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase()
      .slice(0, 12)}`;

    const adminRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M20 Admin",
        password,
        roles: ["admin", "user"],
      },
    });
    expect(adminRes.status()).toBe(201);

    const salesRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: salesEmail,
        displayName: `M20 Sales ${runTag}`,
        password,
        roles: ["sales"],
      },
    });
    expect(salesRes.status()).toBe(201);
    salesUserId = ((await salesRes.json()) as { data: { id: string } }).data.id;

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApiName, label: "M20 CRM" },
    });
    expect(appRes.status()).toBe(201);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApiName,
        label: "Deal",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          { apiName: "stage", label: "Stage", type: "text", required: false },
        ],
      },
    });
    expect(modelRes.status()).toBe(201);
    modelId = ((await modelRes.json()) as { id: string }).id;

    // Grant sales role CRUD
    const permRes = await request.put(`${API_BASE}/admin/roles/sales/permissions`, {
      headers: DEV_HEADERS,
      data: {
        permissions: [
          { modelId, canRead: true, canCreate: true, canUpdate: true, canDelete: true },
        ],
      },
    });
    expect(permRes.status()).toBe(200);

    // Create action script + menu custom action
    const scriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        name: "win_deal",
        label: "Win Deal",
        trigger: "action",
        sourceTs: `if (ctx.record) {
          db.update(ctx.app, ctx.model, ctx.record.id, { stage: "won" }, ctx.record.updatedAt);
        }
        ui.toast("Deal won!", "success");
        ui.refresh();
        return { won: true };`,
      },
    });
    expect(scriptRes.status()).toBe(201);
    const scriptId = ((await scriptRes.json()) as { id: string }).id;

    const actionRes = await request.post(`${API_BASE}/meta/actions`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        scriptId,
        name: "mark_won_menu",
        label: "Mark Won",
        placement: "form",
        formLocation: "menu",
      },
    });
    expect(actionRes.status()).toBe(201);

    // Create initial record
    const recRes = await request.post(`${API_BASE}/data/${appApiName}/${modelApiName}`, {
      headers: DEV_HEADERS,
      data: { title: "Acme Enterprise", stage: "open" },
    });
    expect(recRes.status()).toBe(201);
    recordId = ((await recRes.json()) as { data: { id: string } }).data.id;
  });

  test("M113: Developer Mode role-gating + toggle reveals/hides SystemInfoPanel, technical tooltips, and Edit in Builder", async ({
    page,
  }) => {
    // 1. Sales user without Dev Mode capability cannot see toggle or technical info
    await login(page, salesEmail);
    await page.goto(`/c/MAIN/apps/${appApiName}/${modelApiName}/${recordId}`);
    await expect(page.getByTestId("widget-title")).toBeVisible();
    await expect(page.getByTestId("system-info-panel")).toHaveCount(0);
    await expect(page.getByTestId("edit-in-builder-btn")).toHaveCount(0);
    await expect(page.getByTestId("field-dev-api-title")).toHaveCount(0);

    await page.getByTestId("user-menu-trigger").click();
    await expect(page.getByTestId("user-menu-dev-mode-toggle")).toHaveCount(0);
    await page.keyboard.press("Escape");

    // 2. Admin can toggle Developer Mode ON and see SystemInfoPanel, API badges, and Edit in Builder
    await login(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${appApiName}/${modelApiName}/${recordId}`);
    await expect(page.getByTestId("system-info-panel")).toHaveCount(0);

    await page.getByTestId("user-menu-trigger").click();
    await page.getByTestId("user-menu-dev-mode-toggle").click();

    await expect(page.getByTestId("system-info-panel")).toBeVisible();
    await expect(page.getByTestId("edit-in-builder-btn")).toBeVisible();
    await expect(page.getByTestId("field-dev-api-title")).toBeVisible();

    // Toggle OFF again so subsequent tests start clean
    await page.getByTestId("user-menu-trigger").click();
    await page.getByTestId("user-menu-dev-mode-toggle").click();
    await expect(page.getByTestId("system-info-panel")).toHaveCount(0);
  });

  test("M114: Form ... menu Duplicate Record, Delete, and formLocation: menu custom action", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${appApiName}/${modelApiName}/${recordId}`);

    // Menu action must NOT appear on main action bar
    await expect(page.getByTestId("action-btn-mark_won_menu")).toHaveCount(0);

    // Open ... menu and execute Mark Won custom action
    await page.getByTestId("record-more-actions-btn").click();
    await expect(page.getByTestId("record-action-menu-mark_won_menu")).toBeVisible();
    await page.getByTestId("record-action-menu-mark_won_menu").click();
    await expect(page.getByTestId("widget-stage")).toHaveValue("won");

    // Duplicate Record via ... menu
    await page.getByTestId("record-more-actions-btn").click();
    await page.getByTestId("duplicate-record-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApiName}/${modelApiName}/new$`));
    await expect(page.getByTestId("widget-title")).toHaveValue("Acme Enterprise");
    await page.getByTestId("widget-title").fill("Acme Duplicate");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("chatter-drawer-toggle")).toBeVisible();

    // Delete duplicated record via ... menu
    await page.getByTestId("record-more-actions-btn").click();
    await page.getByTestId("delete-record-btn").click();
    await page.getByTestId("delete-confirm-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApiName}/${modelApiName}$`));
  });

  test("M115: Chatter drawer pulse handle, @mention note with notification, schedule & complete activity, and Attachments tab", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${appApiName}/${modelApiName}/${recordId}`);

    // Open Chatter drawer
    await page.getByTestId("chatter-drawer-toggle").click();
    await expect(page.getByTestId("chatter-drawer-panel")).toBeVisible();

    // Post @mention note
    await page.getByTestId("chatter-note-input").fill(`Checking @${runTag}`);
    await expect(page.getByTestId(`mention-option-${salesUserId}`)).toBeVisible();
    await page.getByTestId(`mention-option-${salesUserId}`).click();
    await page.getByTestId("chatter-note-submit").click();
    await expect(page.getByTestId("record-history-list")).toContainText(
      `Checking @M20 Sales ${runTag}`,
    );

    // Switch to Activities tab, schedule an activity, then mark Done
    await page.getByTestId("chatter-tab-activities").click();
    await page.getByTestId("schedule-activity-btn").click();
    await page.getByTestId("activity-summary-input").fill("Send contract");
    await page.getByTestId("activity-submit-btn").click();
    await expect(page.getByText("Send contract")).toBeVisible();
    await expect(page.getByTestId("chatter-open-count")).toHaveText("1");

    // Mark Done
    await page.locator('[data-testid^="activity-done-btn-"]').first().click();
    await page.locator('[data-testid^="activity-feedback-input-"]').first().fill("Contract sent!");
    await page.locator('[data-testid^="activity-confirm-done-btn-"]').first().click();
    await expect(page.getByTestId("chatter-open-count")).toHaveText("0");

    // Attachments tab renders
    await page.getByTestId("chatter-tab-attachments").click();
    await expect(page.getByTestId("attachment-file-input")).toBeAttached();
  });

  test("M116: EN LTR + AR RTL layout & axe-core WCAG AA audit on Record Form with Chatter Drawer open and ... menu open", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${appApiName}/${modelApiName}/${recordId}`);

    // EN LTR with Chatter Drawer open
    await page.getByTestId("chatter-drawer-toggle").click();
    await expect(page.getByTestId("chatter-drawer-panel")).toBeVisible();
    const enDrawerAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enDrawerAxe.violations).toEqual([]);
    await page.getByTestId("chatter-drawer-close").click();

    // EN LTR with ... menu open
    await page.getByTestId("record-more-actions-btn").click();
    await expect(page.getByTestId("record-more-actions-menu")).toBeVisible();
    const enMenuAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enMenuAxe.violations).toEqual([]);
    await page.keyboard.press("Escape");

    // AR RTL with Chatter Drawer open
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.getByTestId("chatter-drawer-toggle").click();
    await expect(page.getByTestId("chatter-drawer-panel")).toBeVisible();
    const arDrawerAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arDrawerAxe.violations).toEqual([]);
  });
});
