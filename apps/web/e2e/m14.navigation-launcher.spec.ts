import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

// Minimal valid 1x1 PNG
const VALID_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

let runTag = "";
let adminEmail = "";
const adminPassword = "m14-e2e-password-123";
let studioAppApi = "";
let roundtripAppApi = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M14 Circular App Launcher, App Icon Studio & Top Sub-Menu Navigation (M103–M108)", () => {
  let companyId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m14-e2e-${runTag}@example.com`;
    const cleanTag = runTag
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase()
      .slice(0, 10);
    studioAppApi = `m14s_${cleanTag}`;
    roundtripAppApi = `m14r_${cleanTag}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.status()).toBe(200);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    if (!mainCompany) throw new Error("MAIN company not found");
    companyId = mainCompany.id;

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M14 E2E Admin",
        password: adminPassword,
        roles: ["admin", "user"],
      },
    });
    expect(userRes.status()).toBe(201);
    const userId = ((await userRes.json()) as { data: { id: string } }).data.id;

    const memberRes = await request.put(`${API_BASE}/admin/users/${userId}/companies`, {
      headers: DEV_HEADERS,
      data: { companyIds: [companyId] },
    });
    expect(memberRes.status()).toBe(200);
  });

  test("M103: App Icon Studio creates and edits an app with preset icon + custom colors and uploaded PNG icon", async ({
    page,
    request,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.getByTestId("header-builder-link").click();
    await expect(page).toHaveURL(/\/builder$/);

    // Create app with preset icon & custom colors
    await page.getByTestId("new-app-btn").click();
    await expect(page.getByTestId("create-app-dialog")).toBeVisible();
    await page.locator("#app-label").fill("M14 Studio App");
    await page.locator("#app-api-name").fill(studioAppApi);

    await page.getByTestId("icon-studio-search").fill("Briefcase");
    await page.getByTestId("icon-studio-option-Briefcase").click();
    await page.getByTestId("icon-studio-fg-color").fill("#fef08a");
    await page.getByTestId("icon-studio-bg-color").fill("#1e293b");
    await page.getByTestId("create-app-submit").click();

    await expect(page.getByTestId(`app-card-${studioAppApi}`)).toBeVisible();

    // Add 2 models via API so app appears in runtime launcher & submenu
    const overviewRes = await request.get(`${API_BASE}/meta/overview`, { headers: DEV_HEADERS });
    const overview = (await overviewRes.json()) as {
      apps: Array<{ id: string; apiName: string }>;
    };
    const appRow = overview.apps.find((a) => a.apiName === studioAppApi);
    if (!appRow) throw new Error("Created studio app not found");

    for (const [mApi, mLabel] of [
      ["alpha", "Alpha"],
      ["beta", "Beta"],
    ] as const) {
      const mRes = await request.post(`${API_BASE}/meta/apps/${appRow.id}/models`, {
        headers: DEV_HEADERS,
        data: {
          apiName: mApi,
          label: mLabel,
          scope: "company",
          fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
        },
      });
      expect(mRes.status()).toBe(201);
    }

    // Open app in Builder and edit it with uploaded PNG icon
    await page.getByTestId(`app-card-${studioAppApi}`).click();
    await expect(page).toHaveURL(new RegExp(`/builder/apps/${studioAppApi}$`));
    await page.getByTestId("edit-app-btn").click();
    await expect(page.getByTestId("edit-app-dialog")).toBeVisible();

    await page.getByTestId("edit-app-label-input").fill("M14 Studio Updated");
    await page.getByTestId("icon-studio-tab-upload").click();
    await page.getByTestId("icon-studio-file-input").setInputFiles({
      name: "icon.png",
      mimeType: "image/png",
      buffer: VALID_PNG_BYTES,
    });
    await expect(page.getByTestId("edit-app-dialog").locator("img")).toBeVisible();
    await page.getByTestId("edit-app-submit").click();

    await expect(page.getByRole("heading", { name: "M14 Studio Updated" })).toBeVisible();
  });

  test("M104: Lunar Desktop Launcher displays app tiles with labels and opens first readable model", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await expect(page).toHaveURL(/\/c\/MAIN$/);

    const launcher = page.getByTestId("lunar-desktop-launcher");
    await expect(launcher).toBeVisible();

    await expect(page.getByTestId("lunar-bottom-dock")).toBeVisible();
    await expect(page.getByTestId("dock-app-drawer-btn")).toBeVisible();
    await expect(page.getByTestId("dock-builder-btn")).toBeVisible();
    await expect(page.getByTestId("dock-settings-btn")).toBeVisible();

    // Open Launchpad to find newly created app if not pinned yet
    await page.getByTestId("dock-app-drawer-btn").click();
    await expect(page.getByTestId("app-launchpad-overlay")).toBeVisible();
    const launchpadCard = page.getByTestId(`launchpad-app-card-${studioAppApi}`);
    await expect(launchpadCard).toBeVisible();
    await expect(launchpadCard).toContainText("M14 Studio Updated");

    // Clicking app opens its first readable model
    await launchpadCard.getByRole("link").first().click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${studioAppApi}/alpha$`));
    await expect(page.getByRole("heading", { name: "Alpha", exact: true })).toBeVisible();
  });

  test("M105: Top Sub-Menu Bar switches models inside an app with full-width workspace and no left app sidebar", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${studioAppApi}/alpha`);

    const submenu = page.getByTestId("app-submenu-bar");
    await expect(submenu).toBeVisible();
    await expect(submenu).toContainText("M14 Studio Updated");

    // Verify no desktop left app sidebar exists inside company workspace
    await expect(page.locator("aside")).toHaveCount(0);

    // Switch to Beta via Top Sub-Menu Bar
    await page.getByTestId("submenu-model-beta").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${studioAppApi}/beta$`));
    await expect(page.getByRole("heading", { name: "Beta", exact: true })).toBeVisible();
  });

  test("M106: Header quick-access links navigate cleanly between App Launcher, Dashboards, Builder, and Settings", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${studioAppApi}/alpha`);

    await page.getByTestId("header-dashboards-link").click();
    await expect(page).toHaveURL(/\/c\/MAIN\/dashboards$/);

    await page.getByTestId("app-launcher-btn").click();
    await expect(page).toHaveURL(/\/c\/MAIN$/);
    await expect(page.getByTestId("lunar-desktop-launcher")).toBeVisible();

    await page.getByTestId("header-builder-link").click();
    await expect(page).toHaveURL(/\/builder$/);

    await page.goto("/c/MAIN");
    await page.getByTestId("header-settings-link").click();
    await expect(page).toHaveURL(/\/settings$/);
  });

  test("M107: .smapp export and re-import preserves custom app icon", async ({ page, request }) => {
    // Export studioAppApi via API, re-target apiName to roundtripAppApi, and install via API
    const overviewRes = await request.get(`${API_BASE}/meta/overview`, { headers: DEV_HEADERS });
    const overview = (await overviewRes.json()) as {
      apps: Array<{ id: string; apiName: string }>;
    };
    const srcApp = overview.apps.find((a) => a.apiName === studioAppApi);
    if (!srcApp) throw new Error("Source app not found for export");

    const exportRes = await request.post(`${API_BASE}/meta/apps/${srcApp.id}/export`, {
      headers: DEV_HEADERS,
      data: { version: "1.0.0" },
    });
    expect(exportRes.status()).toBe(200);
    const exported = (await exportRes.json()) as {
      package: { manifest: { apiName: string; label: string; iconConfig?: unknown } };
    };
    expect(exported.package.manifest.iconConfig).toMatchObject({
      kind: "upload",
      mimeType: "image/png",
    });

    const reimportedPkg = {
      ...exported.package,
      manifest: {
        ...exported.package.manifest,
        apiName: roundtripAppApi,
        label: "M14 Roundtrip App",
      },
    };

    const planRes = await request.post(`${API_BASE}/meta/packages/plan`, {
      headers: DEV_HEADERS,
      data: { package: reimportedPkg },
    });
    expect(planRes.status()).toBe(200);
    const plan = (await planRes.json()) as { planHash: string };

    const applyRes = await request.post(`${API_BASE}/meta/packages/apply`, {
      headers: DEV_HEADERS,
      data: { package: reimportedPkg, planHash: plan.planHash },
    });
    expect(applyRes.status()).toBe(200);

    // Verify in UI launchpad that re-imported app displays its uploaded PNG icon
    await login(page, adminEmail, adminPassword);
    await page.getByTestId("dock-app-drawer-btn").click();
    await expect(page.getByTestId("app-launchpad-overlay")).toBeVisible();
    const rtTile = page.getByTestId(`launchpad-app-card-${roundtripAppApi}`);
    await expect(rtTile).toBeVisible();
    await expect(rtTile.locator("img")).toBeVisible();
  });

  test("M108: Circular App Launcher and Top Sub-Menu Bar pass WCAG AA axe-core in EN LTR, AR RTL, and Dark Mode", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await expect(page.getByTestId("lunar-desktop-launcher")).toBeVisible();

    // 1. EN LTR Light Mode — Launcher
    const enLauncher = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enLauncher.violations).toEqual([]);

    // 2. EN LTR Light Mode — Top Sub-Menu Bar
    await page.goto(`/c/MAIN/apps/${studioAppApi}/alpha`);
    await expect(page.getByTestId("app-submenu-bar")).toBeVisible();
    const enSubmenu = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enSubmenu.violations).toEqual([]);

    // 3. Dark Mode + AR RTL — Launcher
    await page.goto("/c/MAIN");
    await page.getByTestId("theme-switcher").click();
    await page.getByTestId("theme-option-dark").click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const arDarkLauncher = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arDarkLauncher.violations).toEqual([]);

    // 4. Dark Mode + AR RTL — Top Sub-Menu Bar
    await page.goto(`/c/MAIN/apps/${studioAppApi}/alpha`);
    await expect(page.getByTestId("app-submenu-bar")).toBeVisible();
    const arDarkSubmenu = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arDarkSubmenu.violations).toEqual([]);

    // Reset language & theme for clean browser state
    await page.getByTestId("language-switcher").click();
    await page.getByTestId("theme-switcher").click();
    await page.getByTestId("theme-option-light").click();
  });
});
