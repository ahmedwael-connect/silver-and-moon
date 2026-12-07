import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const BASE_PASSWORD = "m45c-strong-password-123";

let runTag = "";
let adminEmail = "";
let appApiName = "";
let modelApiName = "";

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.evaluate(() => window.localStorage.removeItem("erp:lang"));
  await page.reload();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\//);
}

test.describe.configure({ mode: "serial" });

test.describe("M4.5c Arabic & RTL End-to-End Gate (I01–I08)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);
    runTag = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m45c-admin-${runTag}@example.com`;
    appApiName = `rtl_app_${runTag.slice(-4)}`;
    modelApiName = `rtl_item_${runTag.slice(-4)}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.ok()).toBe(true);
    const companiesJson = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesJson.data.find((c) => c.code === "MAIN");
    expect(mainCompany).toBeDefined();

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: `M45C Admin ${runTag}`,
        password: BASE_PASSWORD,
        roles: ["admin"],
        companyIds: [mainCompany?.id ?? ""],
      },
    });
    expect(userRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApiName, label: `CRM ${runTag}` },
    });
    expect(appRes.ok()).toBe(true);
    const appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApiName,
        label: `Contact ${runTag}`,
        scope: "company",
        fields: [
          { apiName: "full_name", label: "Full Name", type: "text", required: true },
          { apiName: "joined_on", label: "Joined On", type: "date", required: false },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
  });

  test("I01: Login language switcher toggles EN <-> AR, sets dir=rtl, persists across reload, keeps Silver & Moon", async ({
    page,
  }) => {
    await page.context().clearCookies();
    await page.goto("/login");
    await page.evaluate(() => window.localStorage.removeItem("erp:lang"));
    await page.reload();

    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.getByRole("heading", { name: "تسجيل الدخول" })).toBeVisible();
    await expect(page.getByText("Silver & Moon")).toBeVisible();

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    const stored = await page.evaluate(() => window.localStorage.getItem("erp:lang"));
    expect(stored).toBe("ar");
  });

  test("I02: Workspace shell, record list, and record form work end-to-end in Arabic RTL", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await page.goto(`/c/MAIN/apps/${appApiName}/${modelApiName}/new`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.getByLabel("Full Name").fill(`عميل ${runTag}`);
    await page.getByRole("button", { name: "حفظ", exact: true }).click();
    await expect(page).toHaveURL(
      new RegExp(`/c/MAIN/apps/${appApiName}/${modelApiName}/[0-9a-f-]+$`),
    );
    await expect(page.getByText("تم إنشاء السجل.")).toBeVisible();
  });

  test("I03: Builder screens render in Arabic RTL", async ({ page }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.getByTestId("language-switcher").click();
    await page.goto("/builder");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "مُنشئ التطبيقات" })).toBeVisible();
    await expect(page.getByRole("button", { name: "تطبيق جديد" })).toBeVisible();
  });

  test("I04: Settings screens render in Arabic RTL with Western 0-9 digits", async ({ page }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.getByTestId("language-switcher").click();
    for (const [path, heading] of [
      ["/settings", "الإدارة"],
      ["/settings/users", "المستخدمون"],
      ["/settings/companies", "الشركات"],
      ["/settings/roles", "الأدوار والصلاحيات"],
      ["/settings/change-log", "سجل التغييرات العام"],
      ["/settings/security-log", "سجل الأمان"],
    ] as const) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      const text = await page.locator("main").innerText();
      expect(text).not.toMatch(/[٠-٩]/);
    }
  });

  test("I05: Switching AR -> EN restores dir=ltr immediately across shells", async ({ page }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("I06: Brand mark stays dir=ltr and directional icons carry rtl:rotate-180 in Arabic mode", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.getByTestId("language-switcher").click();
    await page.goto("/settings");
    const brandSpan = page.locator('header [dir="ltr"]', { hasText: "Silver & Moon" });
    await expect(brandSpan).toBeVisible();
    const backArrow = page.locator("aside svg.rtl\\:rotate-180").first();
    await expect(backArrow).toBeVisible();
  });

  test("I07: Zero serious/critical axe-core violations in Arabic RTL across Login, Workspace, Builder, and Settings", async ({
    page,
  }) => {
    await page.context().clearCookies();
    await page.goto("/login");
    await page.evaluate(() => window.localStorage.setItem("erp:lang", "ar"));
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const loginAxe = await new AxeBuilder({ page }).analyze();
    expect(
      loginAxe.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
    ).toEqual([]);

    await page.getByLabel("البريد الإلكتروني").fill(adminEmail);
    await page.getByLabel("كلمة المرور").fill(BASE_PASSWORD);
    await page.getByRole("button", { name: "تسجيل الدخول" }).click();
    await expect(page).toHaveURL(/\/c\//);

    for (const path of [
      `/c/MAIN/apps/${appApiName}/${modelApiName}`,
      "/builder",
      "/settings/roles",
      "/settings/security-log",
    ]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const results = await new AxeBuilder({ page }).analyze();
      const seriousOrCritical = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(seriousOrCritical, `RTL axe violations on ${path}`).toEqual([]);
    }
  });

  test("I08: Mobile 375x812 in Arabic RTL has 0px horizontal overflow and working drawer nav", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, BASE_PASSWORD);
    await page.getByTestId("language-switcher").click();
    await page.setViewportSize({ width: 375, height: 812 });

    for (const path of [
      `/c/MAIN/apps/${appApiName}/${modelApiName}`,
      "/builder",
      "/settings/users",
      "/settings/roles",
    ]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `RTL mobile overflow on ${path}`).toBeLessThanOrEqual(0);
    }

    await page.goto("/settings");
    await page.getByRole("button", { name: "فتح قائمة التنقل" }).click();
    await expect(page.getByTestId("mobile-settings-nav")).toBeVisible();
  });
});
