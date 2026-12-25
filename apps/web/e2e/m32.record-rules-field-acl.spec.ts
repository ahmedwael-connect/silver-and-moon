import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const PASSWORD = "m32-strong-password-123";

test.describe("M32 Row-Level Record Rules & Field ACL E2E Gate (M143–M146)", () => {
  let adminEmail = "";
  let salesEmail = "";
  let hrEmail = "";
  let companyId = "";
  let appApiName = "";
  let modelId = "";
  let dealId = "";

  test.beforeAll(async ({ request }) => {
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(-8);
    adminEmail = `m32-e2e-admin-${suffix}@example.com`;
    salesEmail = `m32-e2e-sales-${suffix}@example.com`;
    hrEmail = `m32-e2e-hr-${suffix}@example.com`;
    appApiName = `m32_e2e_${suffix}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, { headers: DEV_HEADERS });
    expect(companiesRes.ok()).toBe(true);
    const companies = ((await companiesRes.json()) as { data: Array<{ id: string; code: string }> })
      .data;
    companyId = companies.find((c) => c.code === "MAIN")?.id ?? "";
    expect(companyId).toBeTruthy();

    for (const u of [
      { email: adminEmail, displayName: "M32 Admin", roles: ["admin"] },
      { email: salesEmail, displayName: "M32 Sales", roles: ["sales"] },
      { email: hrEmail, displayName: "M32 HR", roles: ["hr"] },
    ]) {
      const res = await request.post(`${API_BASE}/admin/users`, {
        headers: DEV_HEADERS,
        data: { ...u, password: PASSWORD, companyIds: [companyId] },
      });
      expect(res.ok()).toBe(true);
    }

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApiName, label: "M32 E2E CRM" },
    });
    expect(appRes.ok()).toBe(true);
    const app = (await appRes.json()) as { id: string };

    const modelRes = await request.post(`${API_BASE}/meta/apps/${app.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "deal",
        label: "Deal",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "salary",
            label: "Salary",
            type: "number",
            readableRoles: ["hr"],
            writableRoles: ["hr"],
          },
          {
            apiName: "notes",
            label: "Notes",
            type: "text",
            writableRoles: ["hr"],
          },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
    const model = (await modelRes.json()) as { id: string };
    modelId = model.id;

    for (const role of ["sales", "hr"]) {
      const pRes = await request.put(`${API_BASE}/meta/permissions`, {
        headers: DEV_HEADERS,
        data: {
          role,
          modelId,
          canRead: true,
          canCreate: true,
          canUpdate: true,
          canDelete: true,
        },
      });
      expect(pRes.ok()).toBe(true);
    }

    const hrLogin = await request.post(`${API_BASE}/auth/login`, {
      data: { email: hrEmail, password: PASSWORD },
    });
    expect(hrLogin.ok()).toBe(true);
    const createDeal = await request.post(`${API_BASE}/data/${appApiName}/deal`, {
      headers: { ...DEV_HEADERS, "x-company-id": companyId },
      data: { title: "Protected Deal", salary: 250000, notes: "HR only note" },
    });
    expect(createDeal.ok()).toBe(true);
    dealId = ((await createDeal.json()) as { data: { id: string } }).data.id;
  });

  test("M143: Builder ModelRecordRulesCard creates and lists a record rule with EN LTR accessibility", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(adminEmail);
    await page.getByLabel(/password/i).fill(PASSWORD);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));

    await page.goto(`/builder/apps/${appApiName}/models/deal`);
    await page.getByTestId("model-workbench-tab-security").click();
    await expect(page.getByTestId("model-record-rules-card")).toBeVisible();

    await page.getByTestId("record-rule-name-input").fill("own_deals_only");
    await page.getByTestId("record-rule-role-input").fill("sales");
    await page
      .getByTestId("record-rule-domain-input")
      .fill(JSON.stringify({ field: "createdBy", op: "eq", value: "$user.id" }));
    await page.getByTestId("record-rule-submit").click();

    await expect(page.getByTestId("record-rule-row-own_deals_only")).toBeVisible();

    const enAxe = await new AxeBuilder({ page })
      .include('[data-testid="model-record-rules-card"]')
      .analyze();
    expect(enAxe.violations).toEqual([]);
  });

  test("M144: Builder ModelRecordRulesCard passes AR RTL accessibility check", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(adminEmail);
    await page.getByLabel(/password/i).fill(PASSWORD);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));

    await page.goto(`/builder/apps/${appApiName}/models/deal`);
    await page.getByTestId("model-workbench-tab-security").click();
    await expect(page.getByTestId("model-record-rules-card")).toBeVisible();

    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const arAxe = await new AxeBuilder({ page })
      .include('[data-testid="model-record-rules-card"]')
      .analyze();
    expect(arAxe.violations).toEqual([]);
  });

  test("M145: Field Edit dialog exposes Readable Roles and Writable Roles controls", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(adminEmail);
    await page.getByLabel(/password/i).fill(PASSWORD);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));

    await page.goto(`/builder/apps/${appApiName}/models/deal`);
    await page.getByTestId("edit-structure-btn").click();
    const salaryRow = page.getByTestId("structure-field-row-salary");
    await expect(salaryRow).toBeVisible();
    await salaryRow.getByRole("button", { name: /edit/i }).click();

    await expect(page.getByTestId("field-editor-readable-roles")).toHaveValue("hr");
    await expect(page.getByTestId("field-editor-writable-roles")).toHaveValue("hr");
  });

  test("M146: Runtime form omits unreadable salary field and renders notes read-only for sales role", async ({
    page,
    request,
  }) => {
    // Remove own_deals_only restriction so sales can open the HR-created deal record to verify field ACL
    const rulesRes = await request.get(`${API_BASE}/meta/models/${modelId}/record-rules`, {
      headers: DEV_HEADERS,
    });
    expect(rulesRes.ok()).toBe(true);
    const rules = ((await rulesRes.json()) as { data: Array<{ id: string }> }).data;
    for (const r of rules) {
      const delRes = await request.delete(`${API_BASE}/meta/record-rules/${r.id}`, {
        headers: { Authorization: DEV_HEADERS.Authorization },
      });
      expect(delRes.ok()).toBe(true);
    }

    await page.goto("/login");
    await page.getByLabel(/email/i).fill(salesEmail);
    await page.getByLabel(/password/i).fill(PASSWORD);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));

    await page.goto(`/c/MAIN/apps/${appApiName}/deal/${dealId}`);
    await expect(page.getByTestId("field-container-title")).toBeVisible();
    await expect(page.getByTestId("field-container-salary")).toHaveCount(0);
    await expect(page.getByTestId("field-container-notes")).toBeVisible();
    const notesInput = page.locator("#field-notes");
    await expect(notesInput).toBeVisible();
    const isDisabledOrReadonly =
      (await notesInput.isDisabled()) || (await notesInput.getAttribute("readonly")) !== null;
    expect(isDisabledOrReadonly).toBe(true);
  });
});
