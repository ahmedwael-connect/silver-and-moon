import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let runTag = "";
let adminEmail = "";
const adminPassword = "m16-e2e-password-123";
let appApiName = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M16 Scripting v2 — Builder, Dynamic Form, Secrets & A11y E2E (M109–M112)", () => {
  let appId = "";
  let modelId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m16-e2e-${runTag}@example.com`;
    appApiName = `m16_e2e_${runTag
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase()
      .slice(0, 12)}`;

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M16 E2E Admin",
        password: adminPassword,
        roles: ["admin", "user"],
      },
    });
    expect(userRes.status()).toBe(201);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApiName, label: "M16 E2E App" },
    });
    expect(appRes.status()).toBe(201);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "ticket",
        label: "Ticket",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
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
          { apiName: "note", label: "Note", type: "text", required: false },
        ],
      },
    });
    expect(modelRes.status()).toBe(201);
    modelId = ((await modelRes.json()) as { id: string }).id;
  });

  test("M109: Builder E2E: create a library script and an on_load + field_change script importing it", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto("/builder/scripts");

    // 1. Create library script via Builder UI
    await page.getByRole("button", { name: "New script" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByLabel("App").selectOption(appId);
    await dialog.getByLabel("Label").fill("M16 Lib");
    await dialog.getByLabel("API name").fill("m16_lib");
    await dialog.getByLabel("Trigger").selectOption("library");
    await dialog.getByRole("button", { name: "Create script" }).click();
    await expect(page).toHaveURL(/\/builder\/scripts\/[a-z0-9]+/i);

    const libScriptId = page.url().split("/").pop() ?? "";
    expect(libScriptId.length).toBeGreaterThan(0);

    const getLib = await page.request.get(`${API_BASE}/meta/scripts/${libScriptId}`, {
      headers: DEV_HEADERS,
    });
    const libDto = (await getLib.json()) as { revision: number };
    const patchLib = await page.request.patch(`${API_BASE}/meta/scripts/${libScriptId}`, {
      headers: DEV_HEADERS,
      data: {
        baseRevision: libDto.revision,
        sourceTs:
          'export function formatNoteLabel(prefix: string): string { return prefix + " (Dynamic)"; }',
      },
    });
    expect(patchLib.status()).toBe(200);

    // 2. Create on_load script via Builder UI
    await page.goto("/builder/scripts");
    await page.getByRole("button", { name: "New script" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("App").selectOption(appId);
    await dialog.getByLabel("Model").selectOption(modelId);
    await dialog.getByLabel("Label").fill("Ticket On Load");
    await dialog.getByLabel("API name").fill("ticket_on_load");
    await dialog.getByLabel("Trigger").selectOption("on_load");
    await dialog.getByRole("button", { name: "Create script" }).click();
    await expect(page).toHaveURL(/\/builder\/scripts\/[a-z0-9]+/i);

    const onLoadId = page.url().split("/").pop() ?? "";
    const getOnLoad = await page.request.get(`${API_BASE}/meta/scripts/${onLoadId}`, {
      headers: DEV_HEADERS,
    });
    const onLoadDto = (await getOnLoad.json()) as { revision: number };
    const patchOnLoad = await page.request.patch(`${API_BASE}/meta/scripts/${onLoadId}`, {
      headers: DEV_HEADERS,
      data: {
        baseRevision: onLoadDto.revision,
        sourceTs: [
          'import { formatNoteLabel } from "lib:m16_lib";',
          'ui.setOptions("priority", [{ value: "urgent", label: "Urgent Only" }]);',
          'ui.setFieldProps("note", { label: formatNoteLabel("Details") });',
          'return { note: "Pre-filled by on_load" };',
        ].join("\n"),
      },
    });
    expect(patchOnLoad.status()).toBe(200);

    // 3. Create field_change script via Builder UI importing the library
    await page.goto("/builder/scripts");
    await page.getByRole("button", { name: "New script" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("App").selectOption(appId);
    await dialog.getByLabel("Model").selectOption(modelId);
    await dialog.getByLabel("Label").fill("Ticket Field Change");
    await dialog.getByLabel("API name").fill("ticket_fc");
    await dialog.getByLabel("Trigger").selectOption("field_change");
    await dialog.locator("#create-script-watch-fields").fill("priority");
    await dialog.getByRole("button", { name: "Create script" }).click();
    await expect(page).toHaveURL(/\/builder\/scripts\/[a-z0-9]+/i);

    const fcId = page.url().split("/").pop() ?? "";
    const getFc = await page.request.get(`${API_BASE}/meta/scripts/${fcId}`, {
      headers: DEV_HEADERS,
    });
    const fcDto = (await getFc.json()) as { revision: number };
    const patchFc = await page.request.patch(`${API_BASE}/meta/scripts/${fcId}`, {
      headers: DEV_HEADERS,
      data: {
        baseRevision: fcDto.revision,
        sourceTs: [
          'import { formatNoteLabel } from "lib:m16_lib";',
          'if (ctx.record.priority === "urgent") {',
          '  ui.setFieldProps("note", { readOnly: true, label: formatNoteLabel("Locked") });',
          "}",
          "return {};",
        ].join("\n"),
      },
    });
    expect(patchFc.status()).toBe(200);
  });

  test("M110: Record Form E2E: on_load and field_change dynamically update select options (ui.setOptions) and field properties (ui.setFieldProps)", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/ticket/new`);

    // Verify on_load applied ui.setFieldProps(label), ui.setOptions, and initial note value
    await expect(page.getByText("Details (Dynamic)")).toBeVisible();
    await expect(page.getByTestId("widget-note")).toHaveValue("Pre-filled by on_load");
    await expect(page.getByTestId("widget-priority").locator('option[value="urgent"]')).toHaveText(
      "Urgent Only",
    );

    // Select "urgent" to trigger field_change -> ui.setFieldProps({ readOnly: true, label: "Locked (Dynamic)" })
    await page.getByTestId("widget-priority").selectOption("urgent");
    await expect(page.getByText("Locked (Dynamic)")).toBeVisible();
    await expect(page.getByTestId("widget-note")).toBeDisabled();
  });

  test("M111: App Secrets & HTTP Allowlist E2E: add/rotate/delete masked secret and add/remove allowlist hostname on /builder/apps/:app", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApiName}`);

    await expect(page.getByTestId("app-integrations-card")).toBeVisible();

    // Add secret
    await page.getByTestId("secret-name-input").fill("PARTNER_KEY");
    await page.getByTestId("secret-value-input").fill("secret-v1-value");
    await page.getByTestId("save-secret-btn").click();
    await expect(page.getByTestId("secret-row-PARTNER_KEY")).toBeVisible();
    await expect(page.getByTestId("secret-row-PARTNER_KEY")).not.toContainText("secret-v1-value");
    await expect(page.getByTestId("secret-row-PARTNER_KEY")).toContainText("••••••••");

    // Rotate secret
    await page.getByTestId("rotate-secret-PARTNER_KEY").click();
    await page.getByTestId("secret-value-input").fill("secret-v2-value");
    await page.getByTestId("save-secret-btn").click();
    await expect(page.getByTestId("secret-row-PARTNER_KEY")).toBeVisible();

    // Delete secret
    await page.getByTestId("delete-secret-PARTNER_KEY").click();
    await expect(page.getByTestId("secret-row-PARTNER_KEY")).toHaveCount(0);

    // Add HTTP allowlist hostname
    await page.getByTestId("allowlist-hostname-input").fill("api.partner.test");
    await page.getByTestId("allowlist-description-input").fill("Partner REST API");
    await page.getByTestId("add-allowlist-btn").click();
    await expect(page.getByTestId("allowlist-row-api.partner.test")).toBeVisible();

    // Delete HTTP allowlist hostname
    await page.getByTestId("delete-allowlist-api.partner.test").click();
    await expect(page.getByTestId("allowlist-row-api.partner.test")).toHaveCount(0);
  });

  test("M112: WCAG AA Accessibility & RTL E2E: Scripting v2 Builder & dynamic form pass @axe-core/playwright in EN LTR and AR RTL", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);

    // EN LTR — Builder App Integrations
    await page.goto(`/builder/apps/${appApiName}`);
    await expect(page.getByTestId("app-integrations-card")).toBeVisible();
    const enBuilderAxe = await new AxeBuilder({ page }).analyze();
    expect(enBuilderAxe.violations).toEqual([]);

    // EN LTR — Dynamic Record Form
    await page.goto(`/c/MAIN/apps/${appApiName}/ticket/new`);
    await expect(page.getByText("Details (Dynamic)")).toBeVisible();
    const enFormAxe = await new AxeBuilder({ page }).analyze();
    expect(enFormAxe.violations).toEqual([]);

    // Switch to AR RTL
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });

    await page.goto(`/builder/apps/${appApiName}`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("app-integrations-card")).toBeVisible();
    const arBuilderAxe = await new AxeBuilder({ page }).analyze();
    expect(arBuilderAxe.violations).toEqual([]);

    await page.goto(`/c/MAIN/apps/${appApiName}/ticket/new`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByText("Details (Dynamic)")).toBeVisible();
    const arFormAxe = await new AxeBuilder({ page }).analyze();
    expect(arFormAxe.violations).toEqual([]);
  });
});
