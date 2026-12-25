import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let adminEmail = "";
const adminPassword = "m33-e2e-password-123";
let appApi = "";
let modelApi = "";
let recordIds: string[] = [];

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M33 Lunar Workbench Design System, Home, Omnibar & Form Sheet (M147–M150)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    const runTag = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
    adminEmail = `m33-e2e-${runTag}@example.com`;
    appApi = `m33_${runTag}`;
    modelApi = `task_${runTag}`;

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
        displayName: "M33 E2E Admin",
        password: adminPassword,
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

    // Create test app + model + 2 records
    const createApp = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: {
        apiName: appApi,
        label: "M33 Workbench App",
        iconConfig: {
          kind: "preset",
          icon: "Layers",
          color: "#ffffff",
          bgColor: "#4f46e5",
          pinned: true,
        },
      },
    });
    expect(createApp.ok()).toBe(true);
    const app = (await createApp.json()) as { id: string };

    const createModel = await request.post(`${API_BASE}/meta/apps/${app.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Workbench Tasks",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(createModel.ok()).toBe(true);
    const model = (await createModel.json()) as { id: string };

    const permRes = await request.put(`${API_BASE}/meta/permissions`, {
      headers: DEV_HEADERS,
      data: {
        role: "admin",
        modelId: model.id,
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: true,
      },
    });
    expect(permRes.ok()).toBe(true);

    const r1 = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompany.id },
      data: { title: "Lunar First Task" },
    });
    expect(r1.ok()).toBe(true);
    const r2 = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompany.id },
      data: { title: "Lunar Second Task" },
    });
    expect(r2.ok()).toBe(true);

    const b1 = (await r1.json()) as { data?: { id: string }; id?: string };
    const b2 = (await r2.json()) as { data?: { id: string }; id?: string };
    recordIds = [b1.data?.id ?? b1.id ?? "", b2.data?.id ?? b2.id ?? ""].filter(Boolean);
  });

  test("M147: Home workspace displays My Workspace strip, always-visible launcher labels, and filter input", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await expect(page.getByTestId("my-workspace-strip")).toBeVisible();
    await expect(page.getByTestId("workspace-activities-card")).toBeVisible();
    await expect(page.getByTestId("workspace-recent-card")).toBeVisible();
    await expect(page.getByTestId("workspace-pinned-card")).toBeVisible();

    await expect(page.getByTestId("lunar-desktop-launcher")).toBeVisible();
    await expect(page.getByTestId(`launcher-app-${appApi}`)).toBeVisible();

    await page.getByTestId("dock-app-drawer-btn").click();
    await expect(page.getByTestId("app-launchpad-overlay")).toBeVisible();
    await page.getByTestId("launchpad-search-input").fill("M33 Workbench");
    await expect(page.getByTestId(`launchpad-app-card-${appApi}`)).toBeVisible();
    await page.getByTestId("launchpad-close-btn").click();
  });

  test("M148: Unified omnibar supports dropdown presets, density toggle, and keyboard shortcuts help", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);
    await expect(page.getByTestId("list-breadcrumbs")).toBeVisible();
    await expect(page.getByTestId("filter-bar")).toBeVisible();

    await page.getByTestId("omnibar-dropdown-trigger").click();
    await expect(page.getByTestId("omnibar-dropdown-panel")).toBeVisible();
    await page.getByTestId("density-compact-btn").click();
    await expect(page.getByTestId("table-scroll-region")).toHaveAttribute(
      "data-density",
      "compact",
    );

    await page.getByTestId("omnibar-preset-mine").click();
    await expect(page.getByTestId("filter-chip")).toBeVisible();

    await page.getByTestId("keyboard-shortcuts-btn").click();
    await expect(page.getByTestId("keyboard-shortcuts-dialog")).toBeVisible();
  });

  test("M149: Form sheet displays breadcrumbs, record display name, pager, sticky dirty pill, and persists chatter state", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);
    await page.getByTestId("record-row").first().click();

    await expect(page.getByTestId("form-breadcrumbs")).toBeVisible();
    await expect(page.getByTestId("form-record-title")).toBeVisible();
    await expect(page.getByTestId("record-pager")).toBeVisible();
    await expect(page.getByTestId("record-pager-status")).toContainText("1 / 2");

    // Dirty pill appears when field is edited
    const titleInput = page.getByTestId("widget-title");
    await titleInput.fill("Updated Lunar Task");
    await expect(page.getByTestId("dirty-save-pill")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("dirty-save-pill")).toBeHidden();

    // Chatter drawer open state persists across reload
    await page.getByTestId("chatter-drawer-toggle").click();
    await expect(page.getByTestId("chatter-drawer-panel")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("chatter-drawer-panel")).toBeVisible();
    await page.getByTestId("chatter-drawer-close").click();

    // Recently viewed appears on Home workspace
    await page.goto("/c/MAIN");
    if (recordIds[0]) {
      await expect(page.getByTestId("workspace-recent-card")).toContainText("Lunar");
    }
  });

  test("M150: Command Palette groups actions/models/recents and Home passes EN LTR + AR RTL axe-core in light and dark themes", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.getByTestId("global-search-trigger").click();
    await expect(page.getByTestId("global-search-dialog")).toBeVisible();
    await expect(page.getByTestId("palette-section-actions")).toBeVisible();
    await expect(page.getByTestId("palette-section-models")).toBeVisible();
    await page.keyboard.press("Escape");

    // Light EN LTR axe check
    const lightEn = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(lightEn.violations).toEqual([]);

    // Switch to dark theme
    await page.evaluate(() => {
      document.documentElement.classList.add("dark");
      window.localStorage.setItem("erp:theme", "dark");
    });
    const darkEn = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(darkEn.violations).toEqual([]);

    // Switch to AR RTL
    await page.evaluate(() => {
      document.documentElement.setAttribute("dir", "rtl");
      document.documentElement.setAttribute("lang", "ar");
    });
    const darkAr = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(darkAr.violations).toEqual([]);

    await page.evaluate(() => {
      document.documentElement.classList.remove("dark");
      window.localStorage.setItem("erp:theme", "light");
    });
    await expect(page.locator('header span[dir="ltr"]')).toHaveCSS("color", "rgb(20, 26, 42)");
    const lightAr = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(lightAr.violations).toEqual([]);
  });
});
