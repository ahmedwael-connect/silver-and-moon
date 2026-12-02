import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75i-admin-${runTag}@example.com`;
const password = "m75i-strong-password-123";
const appApi = `m75i_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "work_item";

let mainCompanyId = "";
let appId = "";
let modelId = "";
let rec1Id = "";
let rec2Id = "";

const nowUtc = new Date();
const currentYear = nowUtc.getUTCFullYear();
const currentMonth = nowUtc.getUTCMonth() + 1;
const nextMonthDate = new Date(Date.UTC(currentYear, currentMonth, 1));
const nextYear = nextMonthDate.getUTCFullYear();
const nextMonth = nextMonthDate.getUTCMonth() + 1;

const pad2 = (n: number): string => String(n).padStart(2, "0");
const currentMonthDateIso = `${currentYear}-${pad2(currentMonth)}-14`;
const nextMonthDateIso = `${nextYear}-${pad2(nextMonth)}-10`;

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5i Kanban & Calendar Views E2E Gate (M63-M66)", () => {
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
        displayName: "M7.5i Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5i E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Work Item",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "todo", label: "To Do" },
                { value: "in_progress", label: "In Progress" },
                { value: "done", label: "Done" },
              ],
            },
          },
          {
            apiName: "priority",
            label: "Priority",
            type: "select",
            required: false,
            config: {
              options: [
                { value: "low", label: "Low" },
                { value: "high", label: "High" },
              ],
            },
          },
          {
            apiName: "due_date",
            label: "Due Date",
            type: "date",
            required: false,
          },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
    const modelBody = (await modelRes.json()) as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    modelId = modelBody.id;
    const statusFieldId = modelBody.fields.find((f) => f.apiName === "status")?.id ?? "";
    expect(statusFieldId).not.toBe("");

    // Configure workflow on status field
    const wfRes = await request.put(`${API_BASE}/meta/models/${modelId}/workflow`, {
      headers: DEV_HEADERS,
      data: {
        fieldId: statusFieldId,
        initialState: "todo",
        lockedStates: ["done"],
        transitions: [
          {
            name: "start",
            label: "Start",
            fromStates: ["todo"],
            toState: "in_progress",
          },
          {
            name: "complete",
            label: "Complete",
            fromStates: ["in_progress"],
            toState: "done",
          },
        ],
      },
    });
    expect(wfRes.ok()).toBe(true);

    // Seed two records
    const r1Res = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: {
        title: "Task Alpha",
        status: "todo",
        priority: "low",
        due_date: currentMonthDateIso,
      },
    });
    expect(r1Res.ok()).toBe(true);
    rec1Id = ((await r1Res.json()) as { data: { id: string } }).data.id;

    const r2Res = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: {
        title: "Task Beta",
        status: "todo",
        priority: "high",
        due_date: nextMonthDateIso,
      },
    });
    expect(r2Res.ok()).toBe(true);
    rec2Id = ((await r2Res.json()) as { data: { id: string } }).data.id;
  });

  test("M63: View switcher URL sync and Kanban board column grouping", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);

    await expect(page.getByTestId("view-switcher")).toBeVisible();
    await page.getByTestId("view-tab-kanban").click();
    await expect(page).toHaveURL(/view=kanban/);

    await expect(page.getByTestId("kanban-board")).toBeVisible();
    await expect(page.getByTestId("kanban-column-todo")).toBeVisible();
    await expect(page.getByTestId("kanban-column-in_progress")).toBeVisible();
    await expect(page.getByTestId("kanban-column-done")).toBeVisible();
    await expect(
      page.getByTestId("kanban-column-todo").getByTestId(`kanban-card-${rec1Id}`),
    ).toBeVisible();

    // Switch groupBy to priority
    await page.getByTestId("kanban-groupby-select").selectOption("priority");
    await expect(page).toHaveURL(/groupBy=priority/);
    await expect(page.getByTestId("kanban-column-low")).toBeVisible();
    await expect(page.getByTestId("kanban-column-high")).toBeVisible();
    await expect(
      page.getByTestId("kanban-column-low").getByTestId(`kanban-card-${rec1Id}`),
    ).toBeVisible();
  });

  test("M64: Kanban card move via accessible Move to... menu (workflow transition + regular select patch) and persistence", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}?view=kanban&groupBy=status`);

    // Move rec1 from todo -> in_progress via workflow transition
    const transitionRespPromise = page.waitForResponse(
      (resp) => resp.url().includes("/transitions/start") && resp.request().method() === "POST",
    );
    await page.getByTestId(`kanban-move-btn-${rec1Id}`).click();
    await page.getByTestId(`kanban-move-option-${rec1Id}-in_progress`).click();
    const transitionResp = await transitionRespPromise;
    expect(transitionResp.status(), await transitionResp.text()).toBe(200);

    await expect(
      page.getByTestId("kanban-column-in_progress").getByTestId(`kanban-card-${rec1Id}`),
    ).toBeVisible();

    // Reload and verify persistence
    await page.reload();
    await expect(
      page.getByTestId("kanban-column-in_progress").getByTestId(`kanban-card-${rec1Id}`),
    ).toBeVisible();

    // Switch to priority groupBy and patch rec1 from low -> high
    await page.getByTestId("kanban-groupby-select").selectOption("priority");
    await expect(page).toHaveURL(/groupBy=priority/);
    await expect(
      page.getByTestId("kanban-column-low").getByTestId(`kanban-card-${rec1Id}`),
    ).toBeVisible();
    await page.getByTestId(`kanban-move-btn-${rec1Id}`).click();
    await page.getByTestId(`kanban-move-option-${rec1Id}-high`).click();

    await expect(
      page.getByTestId("kanban-column-high").getByTestId(`kanban-card-${rec1Id}`),
    ).toBeVisible();
  });

  test("M65: Calendar month grid navigation, record pills on expected dates, and click-through to Record Form", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);

    await page.getByTestId("view-tab-calendar").click();
    await expect(page).toHaveURL(/view=calendar/);
    await expect(page.getByTestId("calendar-grid")).toBeVisible();

    // Current month shows rec1 on currentMonthDateIso
    await expect(
      page
        .getByTestId(`calendar-day-${currentMonthDateIso}`)
        .getByTestId(`calendar-pill-${rec1Id}`),
    ).toBeVisible();

    // Navigate to next month and verify rec2 appears
    await page.getByTestId("calendar-next-month").click();
    await expect(
      page.getByTestId(`calendar-day-${nextMonthDateIso}`).getByTestId(`calendar-pill-${rec2Id}`),
    ).toBeVisible();

    // Click Today to return to current month
    await page.getByTestId("calendar-today").click();
    await expect(
      page
        .getByTestId(`calendar-day-${currentMonthDateIso}`)
        .getByTestId(`calendar-pill-${rec1Id}`),
    ).toBeVisible();

    // Click pill to open Record Form
    await page.getByTestId(`calendar-pill-${rec1Id}`).click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/${modelApi}/${rec1Id}`));
  });

  test("M66: axe-core WCAG AA passes on Kanban Board and Calendar Month views in EN LTR and AR RTL", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    // EN LTR Kanban
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}?view=kanban&groupBy=status`);
    await expect(page.getByTestId("kanban-board")).toBeVisible();
    const enKanbanResults = await new AxeBuilder({ page }).analyze();
    expect(enKanbanResults.violations).toEqual([]);

    // EN LTR Calendar
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}?view=calendar`);
    await expect(page.getByTestId("calendar-grid")).toBeVisible();
    const enCalendarResults = await new AxeBuilder({ page }).analyze();
    expect(enCalendarResults.violations).toEqual([]);

    // Switch to AR RTL via localStorage
    await page.evaluate(() => window.localStorage.setItem("erp:lang", "ar"));
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("calendar-grid")).toBeVisible();

    const arCalendarResults = await new AxeBuilder({ page }).analyze();
    expect(arCalendarResults.violations).toEqual([]);

    await page.getByTestId("view-tab-kanban").click();
    await expect(page.getByTestId("kanban-board")).toBeVisible();
    const arKanbanResults = await new AxeBuilder({ page }).analyze();
    expect(arKanbanResults.violations).toEqual([]);

    // Reset language
    await page.evaluate(() => window.localStorage.setItem("erp:lang", "en"));
  });
});
