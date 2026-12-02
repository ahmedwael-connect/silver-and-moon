import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75j-admin-${runTag}@example.com`;
const password = "m75j-strong-password-123";
const appApi = `m75j_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const contactModelApi = "contact";
const orderModelApi = "order";

let mainCompanyId = "";
let contactId1 = "";
let contactId2 = "";
let orderId1 = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5j Arabic-Aware Search & Global Search E2E Gate (M67-M70)", () => {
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
        displayName: "M7.5j Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5j Search App" },
    });
    expect(appRes.ok()).toBe(true);
    const appId = ((await appRes.json()) as { id: string }).id;

    const contactModelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: contactModelApi,
        label: "Contact",
        scope: "company",
        fields: [
          { apiName: "full_name", label: "Full Name", type: "text", required: true },
          { apiName: "city", label: "City", type: "text", required: false },
        ],
      },
    });
    expect(contactModelRes.ok()).toBe(true);
    const contactModelJson = (await contactModelRes.json()) as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    const contactModelId = contactModelJson.id;
    const contactFullNameId =
      contactModelJson.fields.find((f) => f.apiName === "full_name")?.id ?? "";
    const contactCityId = contactModelJson.fields.find((f) => f.apiName === "city")?.id ?? "";

    const contactSettingsRes = await request.put(
      `${API_BASE}/meta/models/${contactModelId}/settings`,
      {
        headers: DEV_HEADERS,
        data: {
          baseRevision: 1,
          displayFieldId: contactFullNameId,
          defaultColumnIds: [contactFullNameId, contactCityId],
        },
      },
    );
    expect(contactSettingsRes.ok()).toBe(true);

    const orderModelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: orderModelApi,
        label: "Order",
        scope: "company",
        fields: [
          { apiName: "reference", label: "Reference", type: "text", required: true },
          {
            apiName: "customer_id",
            label: "Customer",
            type: "many_to_one",
            required: false,
            config: { targetModelId: contactModelId, onDelete: "restrict" },
          },
        ],
      },
    });
    expect(orderModelRes.ok()).toBe(true);
    const orderModelJson = (await orderModelRes.json()) as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    const orderModelId = orderModelJson.id;
    const orderRefId = orderModelJson.fields.find((f) => f.apiName === "reference")?.id ?? "";
    const orderCustId = orderModelJson.fields.find((f) => f.apiName === "customer_id")?.id ?? "";

    const orderSettingsRes = await request.put(`${API_BASE}/meta/models/${orderModelId}/settings`, {
      headers: DEV_HEADERS,
      data: {
        baseRevision: 1,
        displayFieldId: orderRefId,
        defaultColumnIds: [orderRefId, orderCustId],
      },
    });
    expect(orderSettingsRes.ok()).toBe(true);

    const c1Res = await request.post(`${API_BASE}/data/${appApi}/${contactModelApi}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { full_name: "أَحْمَدُ المِصْرِيّ", city: "القاهرة" },
    });
    expect(c1Res.ok()).toBe(true);
    contactId1 = ((await c1Res.json()) as { data: { id: string } }).data.id;

    const c2Res = await request.post(`${API_BASE}/data/${appApi}/${contactModelApi}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { full_name: "Alexandria Harbor", city: "Alexandria" },
    });
    expect(c2Res.ok()).toBe(true);
    contactId2 = ((await c2Res.json()) as { data: { id: string } }).data.id;

    const o1Res = await request.post(`${API_BASE}/data/${appApi}/${orderModelApi}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { reference: "Alexandria Supply Order", customer_id: contactId2 },
    });
    expect(o1Res.ok()).toBe(true);
    orderId1 = ((await o1Res.json()) as { data: { id: string } }).data.id;
  });

  test("M67: List quick-search with Arabic normalization & fuzzy typo finds matching record", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${contactModelApi}`);

    const searchInput = page.getByTestId("quick-search-input");
    await expect(searchInput).toBeVisible();

    // Arabic normalization: "احمد" matches "أَحْمَدُ المِصْرِيّ"
    await searchInput.fill("احمد");
    await expect(page.getByText("أَحْمَدُ المِصْرِيّ")).toBeVisible();
    await expect(page.getByText("Alexandria Harbor")).toBeHidden();

    // Fuzzy typo: "Alexandira" matches "Alexandria Harbor"
    await searchInput.fill("Alexandira");
    await expect(page.getByText("Alexandria Harbor")).toBeVisible();
    await expect(page.getByText("أَحْمَدُ المِصْرِيّ")).toBeHidden();
  });

  test("M68: Cmd/Ctrl+K Global Search palette opens, searches across models, and navigates to selected record", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN`);
    await expect(page.getByTestId("global-search-trigger")).toBeVisible();

    await page.keyboard.press("Control+k");
    const dialog = page.getByTestId("global-search-dialog");
    await expect(dialog).toBeVisible();

    const input = page.getByTestId("global-search-input");
    await input.fill("Alexandria");

    // Both Contact and Order hits should appear
    const contactHit = page.getByTestId(`global-search-hit-${contactModelApi}-${contactId2}`);
    const orderHit = page.getByTestId(`global-search-hit-${orderModelApi}-${orderId1}`);
    await expect(contactHit).toBeVisible();
    await expect(orderHit).toBeVisible();

    await orderHit.click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/${orderModelApi}/${orderId1}`));
  });

  test("M69: RelationPicker search with Arabic normalization selects related record", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${orderModelApi}/new`);

    const widget = page.getByTestId("widget-customer_id");
    await expect(widget).toBeVisible();

    const pickerInput = widget.locator("input");
    await pickerInput.click();
    await pickerInput.fill("احمد");

    const option = page.getByTestId(`relation-option-${contactId1}`);
    await expect(option).toBeVisible();
    await option.click();

    await expect(pickerInput).toHaveValue("أَحْمَدُ المِصْرِيّ");
  });

  test("M70: @axe-core/playwright WCAG AA passes on Global Search dialog in EN LTR & AR RTL", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN`);

    // EN LTR
    await page.getByTestId("global-search-trigger").click();
    await expect(page.getByTestId("global-search-dialog")).toBeVisible();
    await page.getByTestId("global-search-input").fill("Alexandria");
    await expect(page.getByTestId("global-search-results")).toBeVisible();

    const enAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .include('[data-testid="global-search-dialog"]')
      .analyze();
    expect(enAxe.violations).toEqual([]);

    // Close dialog, switch to Arabic RTL, and re-audit
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("global-search-dialog")).toBeHidden();

    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await page.getByTestId("global-search-trigger").click();
    await expect(page.getByTestId("global-search-dialog")).toBeVisible();
    await page.getByTestId("global-search-input").fill("احمد");
    await expect(page.getByTestId("global-search-results")).toBeVisible();

    const arAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .include('[data-testid="global-search-dialog"]')
      .analyze();
    expect(arAxe.violations).toEqual([]);
  });
});
