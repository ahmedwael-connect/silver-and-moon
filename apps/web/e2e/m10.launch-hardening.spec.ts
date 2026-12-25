import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const userEmail = `m10-user-${runTag}@example.com`;
const initialPassword = "m10-initial-password-123";
const updatedPassword = "m10-updated-password-456";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M10 Launch Hardening, Dark Mode & Account Security E2E Gate (M95-M98)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.status()).toBe(200);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    expect(mainCompany).toBeDefined();
    if (!mainCompany) throw new Error("MAIN company not found");

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: userEmail,
        displayName: "M10 Security User",
        password: initialPassword,
        roles: ["admin", "user"],
      },
    });
    expect(userRes.status()).toBe(201);
    const userId = ((await userRes.json()) as { data: { id: string } }).data.id;

    const memberRes = await request.put(`${API_BASE}/admin/users/${userId}/companies`, {
      headers: DEV_HEADERS,
      data: { companyIds: [mainCompany.id] },
    });
    expect(memberRes.status()).toBe(200);
  });

  test("M95: Dark Mode toggle, reload persistence, and WCAG AA audit in EN LTR and AR RTL", async ({
    page,
  }) => {
    await login(page, userEmail, initialPassword);

    await page.getByTestId("theme-switcher").click();
    await page.getByTestId("theme-option-dark").click();

    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    const storedTheme = await page.evaluate(() => window.localStorage.getItem("erp:theme"));
    expect(storedTheme).toBe("dark");

    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    const enDarkResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enDarkResults.violations).toEqual([]);

    // Switch to Arabic RTL in Dark Mode
    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    const arDarkResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arDarkResults.violations).toEqual([]);
  });

  test("M96: Multi-context active session revocation from /account forces revoked context to /login", async ({
    browser,
  }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    try {
      await login(page1, userEmail, initialPassword);
      await login(page2, userEmail, initialPassword);

      // Navigate to /account via user menu
      await page1.getByTestId("user-menu-trigger").click();
      await page1.getByTestId("user-menu-account").click();
      await expect(page1).toHaveURL(/\/account$/);

      await expect(page1.getByTestId("current-session-badge")).toBeVisible();
      const beforeCount = await page1.getByTestId("revoke-session-btn").count();
      expect(beforeCount).toBeGreaterThanOrEqual(1);
      await page1.getByTestId("revoke-session-btn").first().click();

      await expect(page1.getByText("Session revoked.")).toBeVisible();
      await expect(page1.getByTestId("revoke-session-btn")).toHaveCount(beforeCount - 1);

      // Context 2 should now be unauthenticated and redirected to /login
      await page2.reload();
      await expect(page2).toHaveURL(/\/login/);
    } finally {
      await ctx1.close();
      await ctx2.close();
    }
  });

  test("M97: Self-service password change on /account rotates session and updates login credentials", async ({
    page,
  }) => {
    await login(page, userEmail, initialPassword);
    await page.goto("/account");

    await page.getByLabel("Current password", { exact: true }).fill(initialPassword);
    await page.getByLabel("New password", { exact: true }).fill(updatedPassword);
    await page.getByLabel("Confirm new password", { exact: true }).fill(updatedPassword);
    await page.getByTestId("account-change-password-submit").click();

    await expect(page.getByText("Password updated successfully.")).toBeVisible();

    // Rotated session cookie remains valid after reload
    await page.reload();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByTestId("current-session-badge")).toBeVisible();

    // Sign out and verify old password fails while new password succeeds
    await page.getByTestId("account-back-link").click();
    await expect(page).toHaveURL(/\/c\/MAIN/);
    await page.getByTestId("user-menu-trigger").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel("Email").fill(userEmail);
    await page.getByLabel("Password").fill(initialPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("status")).toContainText(/invalid/i);

    await login(page, userEmail, updatedPassword);

    // Restore initialPassword so --repeat-each=2 remains idempotent
    await page.goto("/account");
    await page.getByLabel("Current password", { exact: true }).fill(updatedPassword);
    await page.getByLabel("New password", { exact: true }).fill(initialPassword);
    await page.getByLabel("Confirm new password", { exact: true }).fill(initialPassword);
    await page.getByTestId("account-change-password-submit").click();
    await expect(page.getByText("Password updated successfully.")).toBeVisible();
  });

  test("M98: /account passes WCAG AA accessibility audit in Light and Dark modes", async ({
    page,
  }) => {
    await login(page, userEmail, initialPassword);
    await page.goto("/account");
    await expect(page.getByTestId("current-session-badge")).toBeVisible();

    // Light mode audit
    await page.getByTestId("theme-switcher").click();
    await page.getByTestId("theme-option-light").click();
    await expect(page.getByTestId("theme-option-light")).toBeHidden();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await expect(page.locator('span[dir="ltr"]')).toHaveCSS("color", "rgb(20, 26, 42)");

    const lightResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(lightResults.violations).toEqual([]);

    // Dark mode audit
    await page.getByTestId("theme-switcher").click();
    await page.getByTestId("theme-option-dark").click();
    await expect(page.getByTestId("theme-option-dark")).toBeHidden();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.locator('span[dir="ltr"]')).not.toHaveCSS("color", "rgb(20, 26, 42)");

    const darkResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(darkResults.violations).toEqual([]);
  });
});
