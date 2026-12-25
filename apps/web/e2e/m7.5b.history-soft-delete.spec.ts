import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75b-admin-${runTag}@example.com`;
const password = "m75b-strong-password-123";
const appApi = `m75b_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "ticket";

let mainCompanyId = "";
let appId = "";

async function ensureChatterOpen(page: Page): Promise<void> {
  const toggle = page.getByTestId("chatter-drawer-toggle");
  const list = page.getByTestId("record-history-list");
  await toggle.or(list).locator("visible=true").first().waitFor({ timeout: 15_000 });
  if (await toggle.isVisible()) {
    await toggle.click();
  }
}

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5b Record History & Soft Delete E2E Gate (M35-M38)", () => {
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
        displayName: "M7.5b Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5b E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Ticket",
        scope: "company",
        fields: [
          { apiName: "subject", label: "Subject", type: "text", required: true, unique: false },
          { apiName: "priority", label: "Priority", type: "text", required: false, unique: false },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
  });

  test("M35: Builder Model Settings enables softDelete and replaces Delete with Archive on Record Form", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-views").click();
    const checkbox = page.getByTestId("settings-soft-delete-checkbox");
    await expect(checkbox).toBeVisible();
    if (!(await checkbox.isChecked())) {
      await checkbox.check();
      await page.getByTestId("save-settings-btn").click();
      await expect(page.getByText(/Model settings saved/)).toBeVisible();
    }

    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await page.getByTestId("widget-subject").fill(`M35 Ticket ${Date.now()}`);
    await page.getByTestId("save-record-btn").click();
    await page.getByTestId("record-more-actions-btn").click();
    await expect(page.getByTestId("archive-record-btn")).toBeVisible();
    await expect(page.getByTestId("delete-record-btn")).toHaveCount(0);
  });

  test("M36: Record History Panel shows Created and Updated entries with field diffs", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    const initialSubject = `M36 Initial ${Date.now()}`;
    const updatedSubject = `M36 Updated ${Date.now()}`;

    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await page.getByTestId("widget-subject").fill(initialSubject);
    await page.getByTestId("widget-priority").fill("low");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("chatter-drawer-toggle")).toBeVisible();

    await page.getByTestId("widget-subject").fill(updatedSubject);
    await page.getByTestId("widget-priority").fill("high");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("save-record-btn")).toBeDisabled();

    await ensureChatterOpen(page);
    await expect(page.getByTestId("record-history-list")).toBeVisible();
    await expect(page.getByTestId("history-entry-update")).toHaveCount(1);
    await expect(page.getByTestId("history-entry-create")).toHaveCount(1);

    const updateEntry = page.getByTestId("history-entry-update");
    await expect(updateEntry.getByTestId("history-diff-subject")).toContainText(initialSubject);
    await expect(updateEntry.getByTestId("history-diff-subject")).toContainText(updatedSubject);
    await expect(updateEntry.getByTestId("history-diff-priority")).toContainText("low");
    await expect(updateEntry.getByTestId("history-diff-priority")).toContainText("high");
  });

  test("M37: Archive & Restore flow hides from active list, shows Archived badge in all/only, read-only form, and restores", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    const subject = `M37 Archive Target ${Date.now()}`;
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await page.getByTestId("widget-subject").fill(subject);
    await page.getByTestId("save-record-btn").click();
    await page.getByTestId("record-more-actions-btn").click();
    await expect(page.getByTestId("archive-record-btn")).toBeVisible();

    await page.getByTestId("archive-record-btn").click();
    await expect(page.getByTestId("delete-record-dialog")).toBeVisible();
    await page.getByTestId("delete-confirm-btn").click();

    // Redirected to active list; archived record is hidden
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/${modelApi}`));
    await expect(page.getByText(subject)).toHaveCount(0);

    // Switch filter to "only" -> visible with Archived badge
    await page.getByTestId("archived-filter-select").selectOption("only");
    await expect(page.getByText(subject)).toBeVisible();
    const row = page.locator('[data-testid="record-row"]', { hasText: subject });
    await expect(row.getByTestId("archived-row-badge")).toBeVisible();

    // Open archived record -> read-only form + Archived banner + Restore button
    await row.click();
    await expect(page.getByTestId("archived-record-banner")).toBeVisible();
    await expect(page.getByTestId("widget-subject")).toBeDisabled();
    await expect(page.getByTestId("save-record-btn")).toHaveCount(0);

    await page.getByTestId("record-more-actions-btn").click();
    await page.getByTestId("restore-record-btn").click();
    await expect(page.getByTestId("archived-record-banner")).toHaveCount(0);
    await expect(page.getByTestId("widget-subject")).toBeEnabled();
    await page.getByTestId("record-more-actions-btn").click();
    await expect(page.getByTestId("archive-record-btn")).toBeVisible();
  });

  test("M38: English LTR & Arabic RTL WCAG AA audit on Record Form with History/Archived & List with Archived filter", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    const subject = `M38 A11y ${Date.now()}`;
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await page.getByTestId("widget-subject").fill(subject);
    await page.getByTestId("save-record-btn").click();
    await page.getByTestId("record-more-actions-btn").click();
    await expect(page.getByTestId("archive-record-btn")).toBeVisible();

    // Archive it so we can audit the archived banner + history panel
    await page.getByTestId("archive-record-btn").click();
    await page.getByTestId("delete-confirm-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/${modelApi}`));

    await page.getByTestId("archived-filter-select").selectOption("only");
    await expect(page.getByText(subject)).toBeVisible();

    // English LTR list audit
    const enListScan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enListScan.violations).toEqual([]);

    // Open archived record form & expand history
    await page.locator('[data-testid="record-row"]', { hasText: subject }).click();
    await expect(page.getByTestId("archived-record-banner")).toBeVisible();
    await ensureChatterOpen(page);
    await expect(page.getByTestId("record-history-list")).toBeVisible();

    const enFormScan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enFormScan.violations).toEqual([]);

    // Switch to Arabic RTL and audit both form and list
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("archived-record-banner")).toBeVisible();
    await ensureChatterOpen(page);
    await expect(page.getByTestId("record-history-list")).toBeVisible();

    const arFormScan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arFormScan.violations).toEqual([]);

    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}?archived=only`);
    await expect(page.getByTestId("archived-filter-select")).toBeVisible();
    const arListScan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arListScan.violations).toEqual([]);
  });
});
