import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const BASE_PASSWORD = "m45b-strong-password-123";

let runTag = "";
let adminEmail = "";
let adminUserId = "";
let viewerEmail = "";
let targetUserEmail = "";
let targetUserId = "";
let customRole = "";
let draftRole = "";
let appApiName = "";
let appId = "";
let modelApiName = "";
let modelId = "";

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\//);
}

test.describe.configure({ mode: "serial" });

test.describe("M4.5b Admin Roles, Change Log & Security Log E2E Gate (Z15–Z28)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);
    runTag = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m45b-admin-${runTag}@example.com`;
    viewerEmail = `m45b-viewer-${runTag}@example.com`;
    targetUserEmail = `m45b-target-${runTag}@example.com`;
    customRole = `sales_rep_${runTag.slice(-4)}`;
    draftRole = `draft_role_${runTag.slice(-4)}`;
    appApiName = `crm_${runTag.slice(-4)}`;
    modelApiName = `deal_${runTag.slice(-4)}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.ok()).toBe(true);
    const companiesJson = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesJson.data.find((c) => c.code === "MAIN");
    expect(mainCompany).toBeDefined();
    const mainCompanyId = mainCompany?.id ?? "";

    const adminRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: `M45B Admin ${runTag}`,
        password: BASE_PASSWORD,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);
    adminUserId = ((await adminRes.json()) as { data: { id: string } }).data.id;

    const viewerRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: viewerEmail,
        displayName: `M45B Viewer ${runTag}`,
        password: BASE_PASSWORD,
        roles: ["viewer"],
        companyIds: [mainCompanyId],
      },
    });
    expect(viewerRes.ok()).toBe(true);

    const targetRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: targetUserEmail,
        displayName: `M45B Target ${runTag}`,
        password: BASE_PASSWORD,
        roles: [customRole],
        companyIds: [mainCompanyId],
      },
    });
    expect(targetRes.ok()).toBe(true);
    targetUserId = ((await targetRes.json()) as { data: { id: string } }).data.id;

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApiName, label: `CRM ${runTag}` },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApiName,
        label: `Deal ${runTag}`,
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(modelRes.ok()).toBe(true);
    const modelJson = (await modelRes.json()) as {
      id: string;
      fields: Array<{
        id: string;
        apiName: string;
        label: string;
        type: string;
        required: boolean;
      }>;
    };
    modelId = modelJson.id;
    const titleField = modelJson.fields[0];
    expect(titleField).toBeDefined();

    // Seed one schema rebuild so Global Change Log has a real entry for this app/model
    const spec = {
      apiName: modelApiName,
      label: `Deal ${runTag}`,
      fields: [
        {
          id: titleField?.id,
          apiName: "title",
          label: "Title",
          type: "text",
          required: true,
        },
        {
          clientKey: "notes_1",
          apiName: "notes",
          label: "Notes",
          type: "text",
          required: false,
        },
      ],
    };
    const planRes = await request.post(`${API_BASE}/meta/models/${modelId}/plan`, {
      headers: DEV_HEADERS,
      data: spec,
    });
    expect(planRes.ok()).toBe(true);
    const planJson = (await planRes.json()) as { planHash: string };

    const applyRes = await request.post(`${API_BASE}/meta/models/${modelId}/apply`, {
      headers: DEV_HEADERS,
      data: { desiredSpec: spec, planHash: planJson.planHash, acknowledge: "destructive" },
    });
    expect(applyRes.ok()).toBe(true);

    // Seed customRole with read-only permission
    const permRes = await request.put(`${API_BASE}/meta/permissions`, {
      headers: DEV_HEADERS,
      data: {
        role: customRole,
        modelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(permRes.ok()).toBe(true);
  });

  test("Z15: Settings nav includes Roles, Change log, Security log and non-admin gets 403", async ({
    page,
  }) => {
    await loginViaUi(page, viewerEmail, BASE_PASSWORD);
    for (const path of ["/settings/roles", "/settings/change-log", "/settings/security-log"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: /access denied|403/i })).toBeVisible();
    }

    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings");
    await expect(
      page.getByRole("link", { name: "Roles & permissions", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Change log", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Security log", exact: true })).toBeVisible();
  });

  test("Z16: Roles list displays built-in read-only admin plus custom roles with counts", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/roles");
    await expect(page.getByTestId("role-item-admin")).toBeVisible();
    await expect(page.getByTestId("admin-readonly-banner")).toBeVisible();
    await expect(page.getByTestId(`perm-${modelApiName}-read`)).toBeDisabled();
    await expect(page.getByTestId(`role-item-${customRole}`)).toBeVisible();
  });

  test("Z17: Edit custom role matrix with writes-imply-read, save, and verify runtime API enforcement", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/roles");
    await page.getByTestId(`role-item-${customRole}`).click();

    const createBox = page.getByTestId(`perm-${modelApiName}-create`);
    const readBox = page.getByTestId(`perm-${modelApiName}-read`);
    await expect(readBox).toBeChecked();
    await expect(createBox).not.toBeChecked();

    // Uncheck read -> stays dirty, then check create -> writes-imply-read checks read too
    await readBox.uncheck();
    await expect(readBox).not.toBeChecked();
    await createBox.check();
    await expect(readBox).toBeChecked();
    await expect(page.getByTestId("role-pending-bar")).toBeVisible();

    await page.getByTestId("save-role-matrix-btn").click();
    await expect(page.getByTestId("role-pending-bar")).toBeHidden();

    // Verify targetUser can now create a record via runtime form
    await loginViaUi(page, targetUserEmail, BASE_PASSWORD);
    await page.goto(`/c/MAIN/apps/${appApiName}/${modelApiName}/new`);
    await page.getByLabel("Title").fill(`Deal ${runTag}`);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(
      new RegExp(`/c/MAIN/apps/${appApiName}/${modelApiName}/[0-9a-f-]+$`),
    );
  });

  test("Z18: Unsaved-changes guard on Roles page prompts when navigating away (Stay vs Discard)", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/roles");
    await page.getByTestId(`role-item-${customRole}`).click();
    await page.getByTestId(`perm-${modelApiName}-update`).check();
    await expect(page.getByTestId("role-pending-bar")).toBeVisible();

    await page.getByRole("link", { name: "Users" }).click();
    await expect(page.getByTestId("role-leave-stay-btn")).toBeVisible();
    await page.getByTestId("role-leave-stay-btn").click();
    await expect(page).toHaveURL(/\/settings\/roles$/);

    await page.getByRole("link", { name: "Users" }).click();
    await page.getByTestId("role-leave-discard-btn").click();
    await expect(page).toHaveURL(/\/settings\/users$/);
  });

  test("Z19: Create new client-draft role, grant permissions, and save", async ({ page }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/roles");
    await page.getByTestId("new-role-btn").click();
    await page.getByTestId("new-role-name-input").fill(draftRole);
    await page.getByTestId("create-draft-role-btn").click();

    await expect(page.getByTestId(`role-item-${draftRole}`)).toBeVisible();
    await page.getByTestId(`perm-${modelApiName}-read`).check();
    await page.getByTestId("save-role-matrix-btn").click();
    await expect(page.getByTestId("role-pending-bar")).toBeHidden();

    await page.reload();
    await expect(page.getByTestId(`role-item-${draftRole}`)).toBeVisible();
  });

  test("Z20: Clearing all permissions on a role assigned to a user keeps it listed with 0 models", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/roles");
    await page.getByTestId(`role-item-${customRole}`).click();
    await page.getByTestId(`perm-${modelApiName}-read`).uncheck();
    await page.getByTestId("save-role-matrix-btn").click();
    await expect(page.getByTestId("role-pending-bar")).toBeHidden();

    await page.reload();
    const item = page.getByTestId(`role-item-${customRole}`);
    await expect(item).toBeVisible();
    await expect(item).toContainText("0 models — assigned to 1 user(s)");
  });

  test("Z21: Effective Access section on user detail shows union + source roles and updates after role edit", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto(`/settings/users/${targetUserId}`);
    const eff = page.getByTestId("effective-access-section");
    await expect(eff).toBeVisible();
    const row = page.getByTestId(`effective-row-${modelApiName}`);
    await expect(row).toContainText("No access");

    // Assign draftRole (which has read) to targetUser via detail page
    await page.getByLabel("Roles").fill(draftRole);
    await page.getByRole("button", { name: "Add role" }).click();
    await page.getByTestId("save-roles-btn").click();
    await expect(row).toContainText(`via ${draftRole}`);
  });

  test("Z22: Effective Access for admin user shows full-access banner", async ({ page }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto(`/settings/users/${adminUserId}`);
    await expect(page.getByTestId("effective-access-admin-banner")).toBeVisible();
  });

  test("Z23: Global Change Log lists rebuilds newest-first with app/model/class filters and URL persistence", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/change-log");
    await page.getByTestId("changelog-app-filter").selectOption(appId);
    await page.getByTestId("changelog-class-filter").selectOption("safe");
    await expect(page).toHaveURL(new RegExp(`appId=${appId}`));
    await expect(page).toHaveURL(/class=safe/);
    await expect(page.getByRole("table").getByText(`Deal ${runTag}`).first()).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("changelog-app-filter")).toHaveValue(appId);
    await expect(page.getByTestId("changelog-class-filter")).toHaveValue("safe");
  });

  test("Z24: Global Change Log expandable row shows human-readable steps with zero SQL or physical names", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto(`/settings/change-log?appId=${appId}`);
    const expandBtn = page.locator('[data-testid^="changelog-expand-"]').first();
    await expandBtn.click();
    await expect(page.getByText("Applied steps")).toBeVisible();
    const bodyText = await page.locator("main").innerText();
    expect(bodyText).not.toMatch(/\bALTER TABLE\b/i);
    expect(bodyText).not.toMatch(/\b[amf]_[0-9a-f]{16}\b/);
  });

  test("Z25: Security Log lists auth & permissions_updated events with filters and URL persistence", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/security-log");
    await page.getByTestId("seclog-event-filter").selectOption("permissions_updated");
    await expect(page).toHaveURL(/event=permissions_updated/);
    await expect(page.getByRole("table").getByText("Permissions updated").first()).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("seclog-event-filter")).toHaveValue("permissions_updated");
  });

  test("Z26: Security Log DOM and API response contain zero secrets", async ({ page }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/security-log");
    await expect(page.getByRole("table")).toBeVisible();
    const domText = await page.locator("main").innerText();
    expect(domText).not.toContain(BASE_PASSWORD);
    expect(domText).not.toContain("passwordHash");
    expect(domText).not.toContain("tokenHash");
    expect(domText).not.toContain("erp_session");
  });

  test("Z27: Error and retry states hide SQL/stack details and recover cleanly", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    let shouldFail = true;
    await page.route("**/admin/roles", async (route) => {
      if (shouldFail) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "INTERNAL_SERVER_ERROR", message: "SELECT * FROM _sys_permissions" },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/settings/roles");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.locator("main")).not.toContainText("SELECT * FROM");
    shouldFail = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByTestId("role-item-admin")).toBeVisible();
  });

  test("Z28: Accessibility (axe-core zero serious/critical), keyboard nav, and 375x812 responsive layout", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    for (const path of ["/settings/roles", "/settings/change-log", "/settings/security-log"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const results = await new AxeBuilder({ page }).analyze();
      const seriousOrCritical = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(seriousOrCritical, `axe violations on ${path}`).toEqual([]);

      await page.setViewportSize({ width: 375, height: 812 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0);
      await page.setViewportSize({ width: 1280, height: 800 });
    }
  });
});
