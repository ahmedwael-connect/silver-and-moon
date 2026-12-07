import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const BASE_PASSWORD = "m45a-strong-password-123";

let runTag = "";
let mainCompanyId = "";
let secondCompanyId = "";
let secondCompanyCode = "";
let adminEmail = "";
let disposableAdminEmail = "";
let viewerEmail = "";
let targetUserEmail = "";
let targetUserId = "";
let inactiveUserEmail = "";

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\//);
}

test.describe.configure({ mode: "serial" });

test.describe("M4.5a Admin Users & Companies E2E Gate (Z01–Z14)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);
    runTag = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m45a-admin-${runTag}@example.com`;
    disposableAdminEmail = `m45a-admin2-${runTag}@example.com`;
    viewerEmail = `m45a-viewer-${runTag}@example.com`;
    targetUserEmail = `m45a-target-${runTag}@example.com`;
    inactiveUserEmail = `m45a-inactive-${runTag}@example.com`;
    secondCompanyCode = `M45A_${runTag.slice(-6).toUpperCase()}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.ok()).toBe(true);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    expect(mainCompany).toBeDefined();
    mainCompanyId = mainCompany?.id ?? "";

    const secondCompRes = await request.post(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
      data: { code: secondCompanyCode, name: `M45a Branch ${runTag}` },
    });
    expect(secondCompRes.ok()).toBe(true);
    secondCompanyId = ((await secondCompRes.json()) as { data: { id: string } }).data.id;
    expect(secondCompanyId).toBeTruthy();

    for (const u of [
      { email: adminEmail, name: `M45a Admin ${runTag}`, roles: ["admin"] },
      { email: disposableAdminEmail, name: `M45a Disposable Admin ${runTag}`, roles: ["admin"] },
      { email: viewerEmail, name: `M45a Viewer ${runTag}`, roles: ["reader"] },
      { email: inactiveUserEmail, name: `M45a Inactive ${runTag}`, roles: ["reader"] },
    ]) {
      const userRes = await request.post(`${API_BASE}/admin/users`, {
        headers: DEV_HEADERS,
        data: {
          email: u.email,
          displayName: u.name,
          password: BASE_PASSWORD,
          roles: u.roles,
          companyIds: [mainCompanyId],
          defaultCompanyId: mainCompanyId,
        },
      });
      expect(userRes.ok()).toBe(true);
      if (u.email === inactiveUserEmail) {
        const createdId = ((await userRes.json()) as { data: { id: string } }).data.id;
        const patchRes = await request.patch(`${API_BASE}/admin/users/${createdId}`, {
          headers: DEV_HEADERS,
          data: { isActive: false },
        });
        expect(patchRes.ok()).toBe(true);
      }
    }
  });

  test("Z01: Settings navigation and admin guard", async ({ page, browser }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);

    // Header & launcher show Settings link for admin
    const settingsLink = page.getByTestId("header-settings-link");
    await expect(settingsLink).toBeVisible();
    await settingsLink.click();

    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { name: "Administration" })).toBeVisible();

    // Navigate to Users and Companies via Settings shell
    await page.getByRole("link", { name: "Manage users" }).click();
    await expect(page).toHaveURL(/\/settings\/users/);
    await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();

    await page.getByRole("link", { name: "Companies", exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/companies/);
    await expect(page.getByRole("heading", { name: "Companies" })).toBeVisible();

    // Non-admin is redirected to /403 and sees no Settings link
    const viewerCtx = await browser.newContext();
    const viewerPage = await viewerCtx.newPage();
    try {
      await loginViaUi(viewerPage, viewerEmail, BASE_PASSWORD);
      await expect(viewerPage.getByTestId("header-settings-link")).toHaveCount(0);
      await expect(viewerPage.getByTestId("launcher-tile-settings")).toHaveCount(0);

      for (const path of ["/settings", "/settings/users", "/settings/companies"]) {
        await viewerPage.goto(path);
        await expect(
          viewerPage.getByRole("heading", { name: /access denied|forbidden/i }),
        ).toBeVisible();
        await expect(viewerPage.getByRole("link", { name: "Go to home" })).toBeVisible();
      }
    } finally {
      await viewerCtx.close();
    }
  });

  test("Z02: Users list search, active filter, page size, URL persistence, and invalid param fallback", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/users");
    await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();

    // Search for runTag inactive user
    const searchInput = page.getByLabel("Search users");
    await searchInput.fill(`m45a-inactive-${runTag}`);
    await expect(page).toHaveURL(new RegExp(`q=m45a-inactive-${runTag}`));
    await expect(page.getByText(inactiveUserEmail)).toBeVisible();

    // Filter to Active -> no results
    await page.getByRole("button", { name: "Active", exact: true }).click();
    await expect(page).toHaveURL(/active=active/);
    await expect(page.getByText("No matching users")).toBeVisible();

    // Filter to Inactive -> user reappears
    await page.getByRole("button", { name: "Inactive", exact: true }).click();
    await expect(page).toHaveURL(/active=inactive/);
    await expect(page.getByText(inactiveUserEmail)).toBeVisible();

    // Change page size to 25 and reload -> URL state persists
    await page.getByLabel("Rows per page").selectOption("25");
    await expect(page).toHaveURL(/size=25/);
    await page.reload();
    await expect(page.getByLabel("Search users")).toHaveValue(`m45a-inactive-${runTag}`);
    await expect(page.getByLabel("Rows per page")).toHaveValue("25");
    await expect(page.getByText(inactiveUserEmail)).toBeVisible();

    // Invalid URL params fall back cleanly with notice
    await page.goto("/settings/users?active=bogus&page=0&size=999");
    await expect(
      page.getByText("Some URL filter parameters were invalid and have been reset to defaults."),
    ).toBeVisible();
    await expect(page.getByLabel("Rows per page")).toHaveValue("50");
  });

  test("Z03: Create user dialog validates errors, creates user, and new user can sign in", async ({
    page,
    browser,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/users");

    await page.getByTestId("new-user-btn").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Weak password inline validation
    await dialog.getByLabel("Email").fill(targetUserEmail);
    await dialog.getByLabel("Display name").fill(`M45a Target ${runTag}`);
    await dialog.getByLabel("Initial password").fill("short");
    await dialog.getByRole("button", { name: "Create user" }).click();
    await expect(dialog.getByRole("alert").filter({ hasText: /12–128 characters/ })).toBeVisible();

    // Duplicate email error from server
    await dialog.getByLabel("Email").fill(adminEmail);
    await dialog.getByLabel("Initial password").fill(BASE_PASSWORD);
    await dialog.getByRole("button", { name: "Create user" }).click();
    await expect(dialog.getByText("An account with that email already exists.")).toBeVisible();

    // Happy path with generated password & role
    await dialog.getByLabel("Email").fill(targetUserEmail);
    await dialog.getByTestId("generate-password-btn").click();
    const generatedPassword = await dialog.getByLabel("Initial password").inputValue();
    expect(generatedPassword.length).toBeGreaterThanOrEqual(12);

    await dialog.getByLabel("Roles").fill("sales_rep");
    await dialog.getByRole("button", { name: "Add role" }).click();
    await expect(dialog.getByTestId("selected-roles")).toContainText("sales_rep");

    await dialog.getByRole("button", { name: "Create user" }).click();
    await expect(dialog).toBeHidden();

    // User appears in search results
    await page.getByLabel("Search users").fill(targetUserEmail);
    const userLink = page.getByRole("link", { name: `M45a Target ${runTag}` });
    await expect(userLink).toBeVisible();
    const href = await userLink.getAttribute("href");
    targetUserId = (href ?? "").split("/").pop() ?? "";
    expect(targetUserId).toBeTruthy();

    // New user can sign in with generated password
    const userCtx = await browser.newContext();
    const userPage = await userCtx.newPage();
    try {
      await loginViaUi(userPage, targetUserEmail, generatedPassword);
    } finally {
      await userCtx.close();
    }
  });

  test("Z04: Edit display name, deactivate user revokes active session, and reactivate restores login", async ({
    page,
    browser,
    request,
  }) => {
    // Reset target user password to known BASE_PASSWORD first so we can sign them in
    const resetRes = await request.post(`${API_BASE}/admin/users/${targetUserId}/reset-password`, {
      headers: DEV_HEADERS,
      data: { newPassword: BASE_PASSWORD },
    });
    expect(resetRes.ok()).toBe(true);

    // Sign in target user in a separate browser context
    const userCtx = await browser.newContext();
    const userPage = await userCtx.newPage();
    await loginViaUi(userPage, targetUserEmail, BASE_PASSWORD);

    try {
      await loginViaUi(page, adminEmail, BASE_PASSWORD);
      await page.goto(`/settings/users/${targetUserId}`);
      await expect(page.getByRole("heading", { name: `M45a Target ${runTag}` })).toBeVisible();

      // Update display name
      const updatedName = `M45a Target Updated ${runTag}`;
      await page.getByLabel("Display name").fill(updatedName);
      await page.getByTestId("save-profile-btn").click();
      await expect(page.getByRole("heading", { name: updatedName })).toBeVisible();

      // Deactivate target user
      await page.getByTestId("user-active-checkbox").uncheck();
      await page.getByTestId("save-status-btn").click();
      await expect(page.getByText("Inactive", { exact: true }).first()).toBeVisible();

      // Target user's existing session is revoked immediately
      await userPage.reload();
      await expect(userPage).toHaveURL(/\/login/);

      // Reactivate target user
      await page.getByTestId("user-active-checkbox").check();
      await page.getByTestId("save-status-btn").click();
      await expect(page.getByText("Active", { exact: true }).first()).toBeVisible();

      // Target user can sign in again
      await loginViaUi(userPage, targetUserEmail, BASE_PASSWORD);
    } finally {
      await userCtx.close();
    }
  });

  test("Z05: Manage user roles on detail page", async ({ page }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto(`/settings/users/${targetUserId}`);

    await page.getByLabel("Roles").fill("inventory_clerk");
    await page.getByRole("button", { name: "Add role" }).click();
    await expect(page.getByTestId("selected-roles")).toContainText("inventory_clerk");

    await page.getByTestId("save-roles-btn").click();
    await expect(page.getByText("Roles updated.")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("selected-roles")).toContainText("inventory_clerk");
    await expect(page.getByTestId("selected-roles")).toContainText("sales_rep");
  });

  test("Z06: Manage user company access and default company", async ({ page, browser }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto(`/settings/users/${targetUserId}`);

    // Grant access to second company and set it as default
    const secondCompanyLabel = page.getByLabel(`M45a Branch ${runTag}`, { exact: false });
    await secondCompanyLabel.check();

    const secondCompanyRow = secondCompanyLabel.locator("xpath=ancestor::div[1]");
    await secondCompanyRow.getByRole("button", { name: "Set as default" }).click();
    await page.getByTestId("save-companies-btn").click();
    await expect(page.getByText("Company access updated.")).toBeVisible();

    // Target user signs in and lands on their new default company
    const userCtx = await browser.newContext();
    const userPage = await userCtx.newPage();
    try {
      await loginViaUi(userPage, targetUserEmail, BASE_PASSWORD);
      await expect(userPage).toHaveURL(new RegExp(`/c/${secondCompanyCode}`));
    } finally {
      await userCtx.close();
    }
  });

  test("Z07: Admin reset password shows one-time password, clears on close, never leaks to storage/URL, and revokes old session", async ({
    page,
    browser,
  }) => {
    // Sign in target user with current BASE_PASSWORD
    const userCtx = await browser.newContext();
    const userPage = await userCtx.newPage();
    await loginViaUi(userPage, targetUserEmail, BASE_PASSWORD);

    try {
      await loginViaUi(page, adminEmail, BASE_PASSWORD);
      await page.goto(`/settings/users/${targetUserId}`);

      await page.getByTestId("open-reset-password-btn").click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();

      await dialog.getByTestId("generate-password-btn").click();
      await dialog.getByRole("button", { name: "Reset password" }).click();

      // One-time reveal shown
      const revealedEl = dialog.getByTestId("one-time-password-value");
      await expect(revealedEl).toBeVisible();
      const newPassword = (await revealedEl.textContent()) ?? "";
      expect(newPassword.length).toBeGreaterThanOrEqual(12);

      // Close dialog -> password cleared from DOM, URL, and storage
      await dialog.getByTestId("reset-password-done-btn").click();
      await expect(dialog).toBeHidden();
      expect(page.url()).not.toContain(newPassword);
      const bodyText = await page.locator("body").textContent();
      expect(bodyText ?? "").not.toContain(newPassword);

      const storageDump = await page.evaluate(() => ({
        local: JSON.stringify(window.localStorage),
        session: JSON.stringify(window.sessionStorage),
      }));
      expect(storageDump.local).not.toContain(newPassword);
      expect(storageDump.session).not.toContain(newPassword);

      // Old session revoked
      await userPage.reload();
      await expect(userPage).toHaveURL(/\/login/);

      // User can sign in with the newly reset password
      await loginViaUi(userPage, targetUserEmail, newPassword);
    } finally {
      await userCtx.close();
    }
  });

  test("Z08: Self-protection confirmation dialog, self-demotion redirect to /403, and LAST_ADMIN error banner", async ({
    browser,
  }) => {
    const admin2Ctx = await browser.newContext();
    const admin2Page = await admin2Ctx.newPage();
    try {
      await loginViaUi(admin2Page, disposableAdminEmail, BASE_PASSWORD);
      await admin2Page.goto("/settings/users");
      await admin2Page.getByLabel("Search users").fill(disposableAdminEmail);
      await admin2Page.getByRole("link", { name: `M45a Disposable Admin ${runTag}` }).click();
      await expect(admin2Page).toHaveURL(/\/settings\/users\//);

      // Intercept once to verify LAST_ADMIN error banner surfaces cleanly
      await admin2Page.route("**/admin/users/*", async (route) => {
        if (route.request().method() === "PATCH") {
          await route.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({
              error: {
                code: "LAST_ADMIN",
                message: "Cannot remove or deactivate the last active administrator.",
              },
            }),
          });
          return;
        }
        await route.continue();
      });

      await admin2Page.getByRole("button", { name: "Remove role admin" }).click();
      await admin2Page.getByTestId("save-roles-btn").click();

      // Confirmation dialog opens; confirm -> server returns LAST_ADMIN banner
      await expect(admin2Page.getByText("Remove your own admin role?")).toBeVisible();
      await admin2Page.getByTestId("confirm-self-action-btn").click();
      await expect(
        admin2Page.getByText("Cannot remove or deactivate the last active administrator."),
      ).toBeVisible();

      // Remove route intercept and perform real self-demotion
      await admin2Page.unroute("**/admin/users/*");
      await admin2Page.getByTestId("save-roles-btn").click();
      await expect(admin2Page.getByText("Remove your own admin role?")).toBeVisible();
      await admin2Page.getByTestId("confirm-self-action-btn").click();

      // Redirected immediately to /403 after refreshUser()
      await expect(admin2Page).toHaveURL(/\/403$/);
    } finally {
      await admin2Ctx.close();
    }
  });

  test("Z09: Create company happy path and duplicate COMPANY_CODE_TAKEN inline error", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/companies");
    await expect(page.getByRole("heading", { name: "Companies" })).toBeVisible();

    const newCode = `NEW_${runTag.slice(-6).toUpperCase()}`;
    const newName = `M45a New Corp ${runTag}`;

    await page.getByTestId("new-company-btn").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Duplicate code error
    await dialog.getByLabel("Code").fill("MAIN");
    await dialog.getByLabel("Name").fill("Duplicate Main");
    await dialog.getByRole("button", { name: "Create company" }).click();
    await expect(dialog.getByText("A company with that code already exists.")).toBeVisible();

    // Happy path
    await dialog.getByLabel("Code").fill(newCode);
    await dialog.getByLabel("Name").fill(newName);
    await dialog.getByRole("button", { name: "Create company" }).click();
    await expect(dialog).toBeHidden();

    const row = page.locator(`tr[data-company-code="${newCode}"]`);
    await expect(row).toBeVisible();
    await expect(row).toContainText(newName);
    await expect(row).toContainText("Active");
  });

  test("Z10: Edit company name, toggle status, immutable code, and LAST_COMPANY banner", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/companies");

    const row = page.locator(`tr[data-company-code="${secondCompanyCode}"]`);
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Edit" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Code")).toBeDisabled();

    // Intercept once to verify LAST_COMPANY banner
    await page.route("**/admin/companies/*", async (route) => {
      if (route.request().method() === "PATCH") {
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "LAST_COMPANY",
              message: "Cannot deactivate the last remaining active company.",
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await dialog.getByTestId("edit-company-active-checkbox").uncheck();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(
      dialog.getByText("Cannot deactivate the last remaining active company."),
    ).toBeVisible();

    // Remove intercept, rename & deactivate for real
    await page.unroute("**/admin/companies/*");
    const renamed = `M45a Branch Renamed ${runTag}`;
    await dialog.getByLabel("Name").fill(renamed);
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden();

    await expect(row).toContainText(renamed);
    await expect(row).toContainText("Inactive");

    // Reactivate company
    await row.getByRole("button", { name: "Edit" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("edit-company-active-checkbox").check();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toContainText("Active");
  });

  test("Z11: Company members drawer shows read-only members, default badge, and links to user detail", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.goto("/settings/companies");

    const row = page.locator(`tr[data-company-code="${secondCompanyCode}"]`);
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "View members" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(targetUserEmail)).toBeVisible();
    await expect(dialog.getByText("Default", { exact: true }).first()).toBeVisible();

    // Click member link -> navigates to user detail
    await dialog.getByRole("link", { name: `M45a Target Updated ${runTag}` }).click();
    await expect(page).toHaveURL(new RegExp(`/settings/users/${targetUserId}`));
  });

  test("Z12: Error and retry states hide SQL/stack details and recover cleanly", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);

    // Forced 500 on GET /admin/users
    let failUsers = true;
    await page.route("**/admin/users**", async (route) => {
      if (failUsers && route.request().method() === "GET") {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "INTERNAL_ERROR",
              message: "SELECT * FROM _sys_users failed at stack frame",
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/settings/users");
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    const usersErrorText = (await page.locator("main").textContent()) ?? "";
    expect(usersErrorText).not.toContain("SELECT *");
    expect(usersErrorText).not.toContain("stack frame");

    failUsers = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByRole("region", { name: "Users table" })).toBeVisible();
    await page.unroute("**/admin/users**");

    // Forced 500 on GET /admin/companies
    let failCompanies = true;
    await page.route("**/admin/companies", async (route) => {
      if (failCompanies && route.request().method() === "GET") {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "INTERNAL_ERROR",
              message: "PG error on _sys_companies",
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/settings/companies");
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    const compErrorText = (await page.locator("main").textContent()) ?? "";
    expect(compErrorText).not.toContain("_sys_companies");

    failCompanies = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByRole("region", { name: "Companies table" })).toBeVisible();
    await page.unroute("**/admin/companies");
  });

  test("Z13: Accessibility audit (axe zero serious/critical), Escape closes dialogs, and keyboard-only user creation", async ({
    page,
  }) => {
    async function assertNoSeriousAxeViolations(contextLabel: string): Promise<void> {
      const results = await new AxeBuilder({ page }).analyze();
      const severe = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(severe, `Axe violations on ${contextLabel}`).toEqual([]);
    }

    await loginViaUi(page, adminEmail, BASE_PASSWORD);

    // Settings home
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Administration" })).toBeVisible();
    await assertNoSeriousAxeViolations("/settings");

    // Users list
    await page.goto("/settings/users");
    await expect(page.getByRole("region", { name: "Users table" })).toBeVisible();
    await assertNoSeriousAxeViolations("/settings/users");

    // Create User dialog: axe + Escape closes + keyboard-only creation
    await page.getByTestId("new-user-btn").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await assertNoSeriousAxeViolations("CreateUserDialog");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    // Keyboard-only user creation
    await page.getByTestId("new-user-btn").focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const kbEmail = `m45a-kb-${runTag}@example.com`;
    await dialog.getByLabel("Email").fill(kbEmail);
    await dialog.getByLabel("Display name").fill(`M45a KB User ${runTag}`);
    await dialog.getByLabel("Initial password").fill(BASE_PASSWORD);
    await dialog.getByLabel("Roles").fill("kb_role");
    await dialog.getByLabel("Roles").press("Enter");
    await expect(dialog.getByTestId("selected-roles")).toContainText("kb_role");
    await dialog.getByRole("button", { name: "Create user" }).focus();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();

    // User detail + Reset Password dialog
    await page.goto(`/settings/users/${targetUserId}`);
    await expect(
      page.getByRole("heading", { name: `M45a Target Updated ${runTag}` }),
    ).toBeVisible();
    await assertNoSeriousAxeViolations("/settings/users/:id");

    await page.getByTestId("open-reset-password-btn").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await assertNoSeriousAxeViolations("ResetPasswordDialog");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    // Companies + Create/Edit/Members dialogs
    await page.goto("/settings/companies");
    await expect(page.getByRole("region", { name: "Companies table" })).toBeVisible();
    await assertNoSeriousAxeViolations("/settings/companies");

    await page.getByTestId("new-company-btn").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await assertNoSeriousAxeViolations("CreateCompanyDialog");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    const row = page.locator(`tr[data-company-code="${secondCompanyCode}"]`);
    await row.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await assertNoSeriousAxeViolations("EditCompanyDialog");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    await row.getByRole("button", { name: "View members" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("region", { name: "Company members table" })).toBeVisible();
    await assertNoSeriousAxeViolations("CompanyMembersDrawer");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("Z14: Mobile 375x812 viewport uses drawer nav, scrollable table regions, and zero horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginViaUi(page, adminEmail, BASE_PASSWORD);

    for (const path of [
      "/settings",
      "/settings/users",
      `/settings/users/${targetUserId}`,
      "/settings/companies",
    ]) {
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `Horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
    }

    // Mobile drawer opens and navigates to Users
    await page.goto("/settings");
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    const drawer = page.getByTestId("mobile-settings-nav");
    await expect(drawer).toBeVisible();
    await drawer.getByRole("link", { name: "Users", exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/users/);
    await expect(page.getByRole("region", { name: "Users table" })).toBeVisible();
  });
});
