import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}`;
const adminEmail = `e2e-admin-${runTag}@example.com`;
const readerEmail = `e2e-reader-${runTag}@example.com`;
const lockEmail = `e2e-lock-${runTag}@example.com`;
const pwUserEmail = `e2e-pw-${runTag}@example.com`;
const basePassword = "e2e-strong-password-123";
const branchCode = `BR${runTag.slice(-6)}`;
const appApi = `e2e_app_${runTag.slice(-6)}`;

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe.configure({ mode: "serial" });

test.describe("M4.1 End-to-End Gate (E01–E13)", () => {
  test.beforeAll(async ({ request }) => {
    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.ok(), await companiesRes.text()).toBe(true);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    expect(mainCompany).toBeDefined();
    const mainId = mainCompany?.id ?? "";

    const branchRes = await request.post(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
      data: { name: `Branch ${runTag.slice(-4)}`, code: branchCode },
    });
    expect(branchRes.ok(), await branchRes.text()).toBe(true);
    const branchId = ((await branchRes.json()) as { data: { id: string } }).data.id;

    for (const u of [
      { email: adminEmail, name: "E2E Admin", roles: ["admin"] },
      { email: readerEmail, name: "E2E Reader", roles: ["e2e_reader"] },
      { email: lockEmail, name: "E2E Lock", roles: ["e2e_reader"] },
      { email: pwUserEmail, name: "E2E Pw", roles: ["e2e_reader"] },
    ]) {
      const uRes = await request.post(`${API_BASE}/admin/users`, {
        headers: DEV_HEADERS,
        data: {
          email: u.email,
          displayName: u.name,
          password: basePassword,
          roles: u.roles,
          companyIds: [mainId, branchId],
          defaultCompanyId: mainId,
        },
      });
      expect(uRes.ok()).toBe(true);
    }

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "E2E Sales" },
    });
    expect(appRes.ok()).toBe(true);
    const appId = ((await appRes.json()) as { id: string }).id;

    const invRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "invoice",
        label: "Invoice",
        scope: "company",
        fields: [{ apiName: "number", label: "Number", type: "text", required: true }],
      },
    });
    expect(invRes.ok()).toBe(true);
    const invId = ((await invRes.json()) as { id: string }).id;

    const secRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "secret_ledger",
        label: "Secret Ledger",
        scope: "company",
        fields: [{ apiName: "note", label: "Note", type: "text" }],
      },
    });
    expect(secRes.ok()).toBe(true);

    const permRes = await request.put(`${API_BASE}/meta/permissions`, {
      headers: DEV_HEADERS,
      data: {
        role: "e2e_reader",
        modelId: invId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(permRes.ok()).toBe(true);
  });

  test("E01: login page renders with no serious or critical axe violations", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    const severe = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(severe).toEqual([]);
  });

  test("E02: bad credentials show generic error, clear password, and 429 shows retry seconds", async ({
    page,
  }) => {
    await page.goto("/login");

    for (let i = 0; i < 5; i++) {
      await loginViaUi(page, lockEmail, "wrong-password-1234");
      await expect(page.getByText("Invalid email or password.")).toBeVisible();
      await expect(page.getByLabel("Password")).toHaveValue("");
    }

    await loginViaUi(page, lockEmail, basePassword);
    await expect(
      page.getByText(/Too many attempts\. Please try again in \d+ seconds\./),
    ).toBeVisible();
  });

  test("E03: successful login lands on default company, cookie is HttpOnly, and shell passes axe", async ({
    page,
  }) => {
    await page.goto("/login");
    await loginViaUi(page, adminEmail, basePassword);

    await expect(page).toHaveURL(/\/c\/MAIN/);
    await expect(page.getByRole("heading", { name: /Welcome to Main Company/ })).toBeVisible();

    const docCookie = await page.evaluate(() => document.cookie);
    expect(docCookie).not.toContain("erp_session");

    const results = await new AxeBuilder({ page }).analyze();
    const severe = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(severe).toEqual([]);
  });

  test("E04: reload keeps session, logout returns to login, and back does not reveal protected data", async ({
    page,
  }) => {
    await page.goto("/login");
    await loginViaUi(page, readerEmail, basePassword);
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.reload();
    await expect(page).toHaveURL(/\/c\/MAIN/);
    await expect(page.getByRole("heading", { name: /Welcome to Main Company/ })).toBeVisible();

    await expect(page.getByTestId("lunar-desktop-launcher")).toBeVisible();
    const launcherTile = page.getByTestId(`launcher-app-${appApi}`);
    if ((await launcherTile.count()) > 0) {
      await launcherTile.click();
    } else {
      await page.getByTestId("desktop-open-launchpad-btn").click();
      await page.getByTestId(`launchpad-app-card-${appApi}`).getByRole("link").click();
    }
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/invoice`));

    await page.getByTestId("user-menu-trigger").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.goBack();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: "Invoice" })).toHaveCount(0);
  });

  test("E05: revoked session redirects to login with returnTo and login returns to that page", async ({
    page,
  }) => {
    await page.goto("/login");
    await loginViaUi(page, readerEmail, basePassword);
    await expect(page).toHaveURL(/\/c\/MAIN/);

    const targetPath = `/c/MAIN/apps/${appApi}/invoice`;
    await page.goto(targetPath);
    await expect(page.getByRole("heading", { name: "Invoice", exact: true })).toBeVisible();

    // Revoke current session via API inside browser context (same-origin cookie)
    await page.evaluate(async () => {
      await fetch("/auth/logout", { method: "POST", credentials: "same-origin" });
    });

    // Next navigation triggers 401 -> redirects to /login?returnTo=...
    await page.goto(targetPath);
    await expect(page).toHaveURL(new RegExp(`/login\\?returnTo=${encodeURIComponent(targetPath)}`));

    await loginViaUi(page, readerEmail, basePassword);
    await expect(page).toHaveURL(targetPath);
    await expect(page.getByRole("heading", { name: "Invoice", exact: true })).toBeVisible();
  });

  test("E06: navigation reflects permissions and hidden model URL shows 404", async ({ page }) => {
    await page.goto("/login");
    await loginViaUi(page, readerEmail, basePassword);
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await expect(page.getByTestId("lunar-desktop-launcher")).toBeVisible();
    const launcherTile = page.getByTestId(`launcher-app-${appApi}`);
    if ((await launcherTile.count()) > 0) {
      await expect(launcherTile).toBeVisible();
    } else {
      await page.getByTestId("desktop-open-launchpad-btn").click();
      await expect(page.getByTestId(`launchpad-app-card-${appApi}`)).toBeVisible();
    }
    await expect(page.locator(`a[href="/c/MAIN/apps/${appApi}/secret_ledger"]`)).toHaveCount(0);

    await page.goto(`/c/MAIN/apps/${appApi}/secret_ledger`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("E07: company switcher changes URL prefix and sends X-Company-Id on /catalog", async ({
    page,
  }) => {
    await page.goto("/login");
    await loginViaUi(page, readerEmail, basePassword);
    await expect(page).toHaveURL(/\/c\/MAIN/);

    const catalogReqPromise = page.waitForRequest(
      (req) => req.url().endsWith("/catalog") && req.headers()["x-company-id"] !== undefined,
    );

    await page.getByTestId("company-switcher").click();
    await page.getByTestId(`company-option-${branchCode}`).click();

    await expect(page).toHaveURL(new RegExp(`/c/${branchCode}`));
    const catalogReq = await catalogReqPromise;
    expect(catalogReq.headers()["x-company-id"]).toBeTruthy();
  });

  test("E08: two tabs stay independent on different companies", async ({ context }) => {
    const tab1 = await context.newPage();
    await tab1.goto("/login");
    await loginViaUi(tab1, readerEmail, basePassword);
    await expect(tab1).toHaveURL(/\/c\/MAIN/);

    const tab2 = await context.newPage();
    await tab2.goto("/c/MAIN");
    await expect(tab2).toHaveURL(/\/c\/MAIN/);

    // Switch tab1 to branchCode
    await tab1.getByTestId("company-switcher").click();
    await tab1.getByTestId(`company-option-${branchCode}`).click();
    await expect(tab1).toHaveURL(new RegExp(`/c/${branchCode}`));

    // Tab2 stays on MAIN even after reload
    await tab2.reload();
    await expect(tab2).toHaveURL(/\/c\/MAIN/);
    await expect(tab2.getByRole("heading", { name: /Welcome to Main Company/ })).toBeVisible();
  });

  test("E09: non-admin gets 403 on /settings and /builder while admin reaches placeholders", async ({
    page,
  }) => {
    await page.goto("/login");
    await loginViaUi(page, readerEmail, basePassword);
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();

    await page.goto("/builder");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();

    // Sign out and log in as admin
    await page.goto("/c/MAIN");
    await page.getByTestId("user-menu-trigger").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await loginViaUi(page, adminEmail, basePassword);
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Administration" })).toBeVisible();

    await page.goto("/builder");
    await expect(page.getByRole("heading", { name: "App Builder" })).toBeVisible();
  });

  test("E10: forced 500 shows friendly retry error with no SQL/stack, and 403/404 pages work", async ({
    page,
  }) => {
    await page.goto("/login");
    await loginViaUi(page, readerEmail, basePassword);
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.route("**/catalog", (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "INTERNAL_ERROR", message: "SELECT * FROM secret" },
        }),
      }),
    );

    await page.reload();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("SELECT * FROM secret");

    await page.unroute("**/catalog");
    await page.goto("/403");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
    await page.goto("/404");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("E11: login and shell are keyboard operable and skip link works", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").focus();
    await page.keyboard.type(readerEmail);
    await page.keyboard.press("Tab");
    await page.keyboard.type(basePassword);
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/\/c\/MAIN/);
    await page.reload();
    await expect(page.getByRole("heading", { name: /Welcome to Main Company/ })).toBeVisible();

    await page.keyboard.press("Tab");
    const skipLink = page.getByRole("link", { name: "Skip to main content" });
    await expect(skipLink).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main-content/);
  });

  test("E12: at 375px width sidebar becomes a drawer and navigation still works", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/login");
    await loginViaUi(page, readerEmail, basePassword);
    await expect(page).toHaveURL(/\/c\/MAIN/);

    const menuBtn = page.getByRole("button", { name: "Open navigation menu" });
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();

    const drawer = page.getByTestId("mobile-drawer-nav");
    await expect(drawer).toBeVisible();
    await drawer.locator(`a[href="/c/MAIN/apps/${appApi}/invoice"]`).click();

    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/invoice`));
    await expect(page.getByRole("heading", { name: "Invoice", exact: true })).toBeVisible();
  });

  test("E13: change password from user menu handles errors and allows login with new password", async ({
    page,
  }) => {
    await page.goto("/login");
    await loginViaUi(page, pwUserEmail, basePassword);
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.getByTestId("user-menu-trigger").click();
    await page.getByRole("menuitem", { name: "Change password" }).click();

    // Wrong current password
    await page.getByLabel("Current password").fill("wrong-current-pw");
    await page.getByLabel("New password").fill("new-strong-password-456");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Invalid email or password.")).toBeVisible();

    // Weak new password
    await page.getByLabel("Current password").fill(basePassword);
    await page.getByLabel("New password").fill("short");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Password must be 12–128 characters/)).toBeVisible();

    // Valid password change
    const newPw = "updated-strong-password-789";
    await page.getByLabel("Current password").fill(basePassword);
    await page.getByLabel("New password").fill(newPw);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Your password has been updated.")).toBeVisible();

    // Sign out and verify login with new password
    await page.getByTestId("user-menu-trigger").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await loginViaUi(page, pwUserEmail, newPw);
    await expect(page).toHaveURL(/\/c\/MAIN/);
  });
});
