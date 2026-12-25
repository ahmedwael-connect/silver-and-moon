import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let adminEmail = "";
const adminPassword = "m40-e2e-password-123";
let appApi = "";
let modelApi = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await expect(page.getByTestId("login-brand-logo")).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M40 Brushed-Silver Brand Logo & Lunar OS Desktop Dock (M175–M178)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    const runTag = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
    adminEmail = `m40-e2e-${runTag}@example.com`;
    appApi = `m40_${runTag}`;
    modelApi = `item_${runTag}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.status()).toBe(200);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    if (!mainCompany) throw new Error("MAIN company not found");

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        password: adminPassword,
        displayName: "M40 Admin",
        roleNames: ["admin"],
        companyIds: [mainCompany.id],
      },
    });
    expect(userRes.status()).toBe(201);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: {
        apiName: appApi,
        label: "M40 Lunar App",
        iconConfig: {
          kind: "preset",
          icon: "Sparkles",
          color: "#ffffff",
          bgColor: "#4f46e5",
          pinned: true,
        },
      },
    });
    expect(appRes.status()).toBe(201);
    const appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "M40 Item",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(modelRes.status()).toBe(201);
  });

  test("M175: Brushed-silver logo renders cleanly on Login page and Topbar", async ({ page }) => {
    await login(page, adminEmail, adminPassword);
    await expect(page.getByTestId("topbar-brand-mark")).toBeVisible();
  });

  test("M176: Home Desktop shows Pinned Apps and floating Bottom Dock with admin shortcuts", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await expect(page.getByTestId("lunar-desktop-launcher")).toBeVisible();
    await expect(page.getByTestId("pinned-apps-section")).toBeVisible();
    await expect(page.getByTestId(`launcher-app-${appApi}`)).toBeVisible();
    await expect(page.getByTestId("lunar-bottom-dock")).toBeVisible();
    await expect(page.getByTestId("dock-app-drawer-btn")).toBeVisible();
    await expect(page.getByTestId("dock-builder-btn")).toBeVisible();
    await expect(page.getByTestId("dock-settings-btn")).toBeVisible();
  });

  test("M177: Open Launchpad App Drawer from Dock, search, unpin and re-pin persisting across reload", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.getByTestId("dock-app-drawer-btn").click();
    await expect(page.getByTestId("app-launchpad-overlay")).toBeVisible();

    await page.getByTestId("launchpad-search-input").fill("M40 Lunar");
    await expect(page.getByTestId(`launchpad-app-card-${appApi}`)).toBeVisible();

    await page.getByTestId(`launchpad-pin-toggle-${appApi}`).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("app-launchpad-overlay")).toHaveCount(0);
    await expect(page.getByTestId(`launcher-app-${appApi}`)).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId(`launcher-app-${appApi}`)).toHaveCount(0);

    await page.getByTestId("dock-app-drawer-btn").click();
    await page.getByTestId("launchpad-search-input").fill("M40 Lunar");
    await page.getByTestId(`launchpad-pin-toggle-${appApi}`).click();
    await page.getByTestId("launchpad-close-btn").click();
    await expect(page.getByTestId(`launcher-app-${appApi}`)).toBeVisible();
  });

  test("M178: WCAG AA accessibility for Desktop, Bottom Dock, and open Launchpad in EN LTR & AR RTL", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await expect(page.getByTestId("lunar-bottom-dock")).toBeVisible();

    const enDesktopScan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enDesktopScan.violations).toEqual([]);

    await page.getByTestId("dock-app-drawer-btn").click();
    await expect(page.getByTestId("app-launchpad-overlay")).toBeVisible();
    const enLaunchpadScan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(enLaunchpadScan.violations).toEqual([]);
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "AR" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const arDesktopScan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arDesktopScan.violations).toEqual([]);
  });
});
