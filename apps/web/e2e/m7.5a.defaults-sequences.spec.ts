import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75a-admin-${runTag}@example.com`;
const viewerEmail = `m75a-viewer-${runTag}@example.com`;
const password = "m75a-strong-password-123";
const appApi = `m75a_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "invoice";

let mainCompanyId = "";
let appId = "";

async function loginAs(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5a Defaults, Blank-Required-Text & Sequences E2E Gate (M31-M34)", () => {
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
        displayName: "M7.5a Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const viewerRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: viewerEmail,
        displayName: "M7.5a Viewer",
        password,
        roles: [],
        companyIds: [mainCompanyId],
      },
    });
    expect(viewerRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5a E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true, unique: true },
          {
            apiName: "customer_name",
            label: "Customer Name",
            type: "text",
            required: true,
            unique: false,
          },
          {
            apiName: "status_note",
            label: "Status Note",
            type: "text",
            required: false,
            unique: false,
          },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
  });

  test("M31: Builder Sequences: create, live preview, edit, toggle, and delete at /builder/sequences", async ({
    page,
  }) => {
    await loginAs(page, adminEmail);
    await page.goto("/builder/sequences");
    await expect(page.getByTestId("builder-sequences-page")).toBeVisible();
    await page.locator("#sequences-filter-app").selectOption(appId);

    // Create primary sequence
    await page.getByTestId("new-sequence-btn").click();
    await page.locator("#seq-app").selectOption(appId);
    await page.locator("#seq-name").fill("inv_seq");
    await page.locator("#seq-label").fill("Invoice Seq");
    await page.locator("#seq-prefix").fill("INV-");
    await page.locator("#seq-padding").fill("4");
    await page.locator("#seq-start").fill("1");
    await expect(page.getByTestId("sequence-live-preview")).toHaveText("INV-0001");
    await page.getByTestId("save-sequence-btn").click();

    await expect(page.getByTestId("sequence-row-inv_seq")).toBeVisible();

    // Edit label
    await page.getByTestId("edit-sequence-inv_seq").click();
    await page.locator("#seq-label").fill("Invoice Number");
    await page.getByTestId("save-sequence-btn").click();
    await expect(page.getByTestId("sequence-row-inv_seq")).toContainText("Invoice Number");

    // Toggle disabled & re-enable
    await page.getByTestId("toggle-sequence-inv_seq").click();
    await expect(page.getByTestId("sequence-row-inv_seq")).toContainText("Disabled");
    await page.getByTestId("toggle-sequence-inv_seq").click();
    await expect(page.getByTestId("sequence-row-inv_seq")).toContainText("Enabled");

    // Create & delete a temporary sequence
    await page.getByTestId("new-sequence-btn").click();
    await page.locator("#seq-app").selectOption(appId);
    await page.locator("#seq-name").fill("temp_seq");
    await page.locator("#seq-label").fill("Temp Seq");
    await page.getByTestId("save-sequence-btn").click();
    await expect(page.getByTestId("sequence-row-temp_seq")).toBeVisible();

    await page.getByTestId("delete-sequence-temp_seq").click();
    await page.getByTestId("confirm-delete-sequence-btn").click();
    await expect(page.getByTestId("sequence-row-temp_seq")).toHaveCount(0);
  });

  test("M32: Builder Field Defaults & Auto-Sequence: configure, apply metadata-only plan, and verify in Record Form", async ({
    page,
  }) => {
    await loginAs(page, adminEmail);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await expect(page.getByRole("heading", { name: /Invoice/i })).toBeVisible();
    await page.getByTestId("edit-structure-btn").click();

    // Edit 'code' field to attach inv_seq
    await page
      .getByTestId("structure-field-row-code")
      .getByRole("button", { name: "Edit" })
      .click();
    await expect(page.getByTestId("field-editor-sequence")).toBeVisible();
    const seqOption = page.getByTestId("field-editor-sequence").locator("option", {
      hasText: "inv_seq",
    });
    const seqVal = await seqOption.getAttribute("value");
    expect(seqVal).toBeTruthy();
    await page.getByTestId("field-editor-sequence").selectOption(seqVal ?? "");
    await expect(page.getByTestId("field-editor-default")).toBeDisabled();
    await page.getByTestId("field-editor-save").click();

    // Edit 'status_note' field to set defaultValue = "Draft"
    await page
      .getByTestId("structure-field-row-status_note")
      .getByRole("button", { name: "Edit" })
      .click();
    await page.getByTestId("field-editor-default").fill("Draft");
    await page.getByTestId("field-editor-save").click();

    // Review & Apply Plan
    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    // Open Record Form in create mode
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await expect(page.getByTestId("widget-code")).toHaveAttribute("placeholder", "Auto-generated");
    await expect(page.getByTestId("widget-status_note")).toHaveValue("Draft");

    // Submit with blank code & valid customer_name
    await page.getByTestId("widget-customer_name").fill("Acme Trading");
    await page.getByTestId("save-record-btn").click();

    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/${modelApi}/[0-9a-f-]+`));
    await expect(page.getByTestId("widget-code")).toHaveValue("INV-0001");
    await expect(page.getByTestId("widget-status_note")).toHaveValue("Draft");
  });

  test("M33: Blank required text blocked on Record Form and non-admin receives 403 on /builder/sequences", async ({
    page,
    browser,
  }) => {
    await loginAs(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await page.getByTestId("widget-customer_name").fill("   ");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByText("This field is required.")).toBeVisible();

    // Log in as non-admin viewer in a fresh context and verify 403 on /builder/sequences
    const viewerCtx = await browser.newContext();
    const viewerPage = await viewerCtx.newPage();
    try {
      await loginAs(viewerPage, viewerEmail);
      await viewerPage.goto("/builder/sequences");
      await expect(viewerPage.getByText(/403|Forbidden|permission/i).first()).toBeVisible();
    } finally {
      await viewerCtx.close();
    }
  });

  test("M34: English LTR & Arabic RTL axe-core WCAG AA audit on /builder/sequences and Record Form", async ({
    page,
  }) => {
    await loginAs(page, adminEmail);

    // 1. English LTR on /builder/sequences
    await page.goto("/builder/sequences");
    await expect(page.getByTestId("builder-sequences-page")).toBeVisible();
    const enSeqAxe = await new AxeBuilder({ page }).analyze();
    expect(enSeqAxe.violations).toEqual([]);

    // 2. English LTR on Record Form
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await expect(page.getByTestId("widget-code")).toBeVisible();
    const enFormAxe = await new AxeBuilder({ page }).analyze();
    expect(enFormAxe.violations).toEqual([]);

    // 3. Switch to Arabic RTL and audit both pages
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.goto("/builder/sequences");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("builder-sequences-page")).toBeVisible();
    const arSeqAxe = await new AxeBuilder({ page }).analyze();
    expect(arSeqAxe.violations).toEqual([]);

    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("widget-code")).toBeVisible();
    const arFormAxe = await new AxeBuilder({ page }).analyze();
    expect(arFormAxe.violations).toEqual([]);
  });
});
