import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75d-admin-${runTag}@example.com`;
const password = "m75d-strong-password-123";
const appApi = `m75d_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "task_item";
const scheduleName = `nightly_sync_${runTag.replace(/[^a-z0-9]/g, "").slice(-6)}`;

let mainCompanyId = "";
let appId = "";
let modelId = "";
let okScriptId = "";
let failScriptId = "";
let failScheduleId = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5d Jobs & Schedules E2E Gate (M43-M46)", () => {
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
        displayName: "M7.5d Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5d E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Task Item",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(modelRes.ok()).toBe(true);
    modelId = ((await modelRes.json()) as { id: string }).id;

    // Scheduled script that succeeds
    const okScriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        name: "e2e_ok_scheduled",
        label: "E2E OK Scheduled",
        trigger: "scheduled",
        sourceTs: `
          log.info("E2E scheduled job executed", ctx.payload);
          return { ok: true, e2e: true };
        `,
        enabled: true,
      },
    });
    expect(okScriptRes.ok()).toBe(true);
    okScriptId = ((await okScriptRes.json()) as { id: string }).id;

    // Scheduled script that fails immediately (maxAttempts: 1)
    const failScriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        name: "e2e_fail_scheduled",
        label: "E2E Fail Scheduled",
        trigger: "scheduled",
        sourceTs: `abort("E2E_FAIL", "Intentional E2E failure");`,
        enabled: true,
      },
    });
    expect(failScriptRes.ok()).toBe(true);
    failScriptId = ((await failScriptRes.json()) as { id: string }).id;

    const failSchedRes = await request.post(`${API_BASE}/meta/schedules`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        scriptId: failScriptId,
        name: `e2e_fail_sched_${runTag.replace(/[^a-z0-9]/g, "").slice(-5)}`,
        label: "E2E Fail Schedule",
        cronExpr: "0 0 1 1 *",
        maxAttempts: 1,
        enabled: false,
      },
    });
    expect(failSchedRes.ok()).toBe(true);
    failScheduleId = ((await failSchedRes.json()) as { data: { id: string } }).data.id;

    // after_create script that enqueues a delayed job (3600s) for deterministic Cancel test (M45)
    const afterCreateRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        name: "e2e_enqueue_delayed",
        label: "E2E Enqueue Delayed",
        trigger: "after_create",
        sourceTs: `
          jobs.enqueue("e2e_ok_scheduled", { delayed: true }, { delaySeconds: 3600 });
        `,
        enabled: true,
      },
    });
    expect(afterCreateRes.ok()).toBe(true);
  });

  test("M43: Builder Schedules — create schedule with cron expression, verify nextRunAt, edit, and trigger Run now", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/builder/schedules");
    await expect(page.getByTestId("builder-schedules-page")).toBeVisible();

    await page.getByTestId("new-schedule-btn").click();
    const dialog = page.getByTestId("schedule-editor-dialog");
    await expect(dialog).toBeVisible();

    await dialog.locator("#schedule-app").selectOption(appId);
    await dialog.locator("#schedule-script").selectOption(okScriptId);
    await dialog.locator("#schedule-name").fill(scheduleName);
    await dialog.locator("#schedule-label").fill("Nightly E2E Sync");
    await dialog.locator("#schedule-cron").fill("15 * * * *");
    await expect(dialog.getByText(/Next UTC run:/)).toBeVisible();

    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).not.toBeVisible();

    const card = page.getByTestId(`schedule-card-${scheduleName}`);
    await expect(card).toBeVisible();
    await expect(card).toContainText("Nightly E2E Sync");
    await expect(card).toContainText("15 * * * *");

    // Edit label
    await card.getByRole("button", { name: "Edit" }).click();
    await expect(dialog).toBeVisible();
    await dialog.locator("#schedule-label").fill("Nightly E2E Sync v2");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).not.toBeVisible();
    await expect(card).toContainText("Nightly E2E Sync v2");

    // Trigger Run now
    await page.getByTestId(`schedule-run-now-${scheduleName}`).click();
    await expect(page.getByText("Job enqueued for immediate execution.")).toBeVisible();
  });

  test("M44: Settings Background Jobs — inspect triggered job and verify completed status & result", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/settings/jobs");
    await expect(page.getByTestId("settings-jobs-page")).toBeVisible();

    // Poll refresh until the JobWorker completes the job
    await expect(async () => {
      await page.getByTestId("refresh-jobs-btn").click();
      const okRow = page.locator("tr", { hasText: "e2e_ok_scheduled" }).first();
      await expect(okRow).toBeVisible();
      await expect(okRow).toContainText("Completed");
    }).toPass({ timeout: 20_000, intervals: [1000] });

    const okRow = page.locator("tr", { hasText: "e2e_ok_scheduled" }).first();
    await okRow.getByRole("button", { name: "Inspect job" }).click();
    const detailDialog = page.getByTestId("job-detail-dialog");
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog).toContainText('"e2e": true');
    await detailDialog.getByRole("button", { name: "Close" }).first().click();
  });

  test("M45: Failed job retry & pending job cancel flow in /settings/jobs", async ({
    page,
    request,
  }) => {
    // 1. Trigger failing schedule (maxAttempts: 1) so it lands in Failed
    const failRunRes = await request.post(`${API_BASE}/meta/schedules/${failScheduleId}/run`, {
      headers: DEV_HEADERS,
      data: {},
    });
    expect(failRunRes.ok()).toBe(true);
    const failedJobId = ((await failRunRes.json()) as { data: { id: string } }).data.id;

    // 2. Create a record to trigger after_create delayed job (delaySeconds: 3600) so it stays Pending
    const recRes = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: {
        ...DEV_HEADERS,
        "x-company-id": mainCompanyId,
      },
      data: { title: "Delayed job trigger" },
    });
    expect(recRes.ok()).toBe(true);

    await loginAsAdmin(page);
    await page.goto("/settings/jobs");
    await expect(page.getByTestId("settings-jobs-page")).toBeVisible();

    // Wait for failedJobId to reach Failed
    await expect(async () => {
      await page.getByTestId("refresh-jobs-btn").click();
      await expect(page.getByTestId(`job-row-${failedJobId}`)).toContainText("Failed");
    }).toPass({ timeout: 20_000, intervals: [1000] });

    // Retry failed job -> toast & status transitions
    await page.getByTestId(`job-retry-${failedJobId}`).click();
    await expect(page.getByText("Job queued for retry.")).toBeVisible();

    // Filter to Pending and cancel the delayed job
    await page.locator("#jobs-status-filter").selectOption("pending");
    const pendingCancelBtn = page.locator('[data-testid^="job-cancel-"]').first();
    await expect(pendingCancelBtn).toBeVisible();
    await pendingCancelBtn.click();
    await expect(page.getByText("Job cancelled.")).toBeVisible();
  });

  test("M46: Builder Schedules & Settings Background Jobs pass axe-core WCAG AA in English LTR and Arabic RTL", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    // English LTR
    await page.goto("/builder/schedules");
    await expect(page.getByTestId("builder-schedules-page")).toBeVisible();
    const enSchedAxe = await new AxeBuilder({ page }).analyze();
    expect(enSchedAxe.violations).toEqual([]);

    await page.goto("/settings/jobs");
    await expect(page.getByTestId("settings-jobs-page")).toBeVisible();
    const enJobsAxe = await new AxeBuilder({ page }).analyze();
    expect(enJobsAxe.violations).toEqual([]);

    // Switch to Arabic RTL
    await page.evaluate(() => {
      localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await page.goto("/builder/schedules");
    await expect(page.getByTestId("builder-schedules-page")).toBeVisible();
    const arSchedAxe = await new AxeBuilder({ page }).analyze();
    expect(arSchedAxe.violations).toEqual([]);

    await page.goto("/settings/jobs");
    await expect(page.getByTestId("settings-jobs-page")).toBeVisible();
    const arJobsAxe = await new AxeBuilder({ page }).analyze();
    expect(arJobsAxe.violations).toEqual([]);
  });
});
