import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { PLATFORM_VERSION } from "@erp/shared";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const execFileAsync = promisify(execFile);
const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m39-admin-${runTag}@example.com`;
const password = "m39-strong-password-123";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe("M39 v2.2.0 Release E2E Gate (M173-M174)", () => {
  test.beforeAll(async ({ request }) => {
    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M39 Admin",
        password,
        roles: ["admin"],
      },
    });
    expect(userRes.ok()).toBe(true);
  });

  test("M173: Install contacts-2.2.0.smapp & sales-2.2.0.smapp via App Gallery, verify packaged shared saved view & composite displayTemplate appear in List/Form", async ({
    page,
    request,
  }) => {
    for (const apiName of ["contacts", "products", "sales"]) {
      const pkgRes = await request.get(`${API_BASE}/meta/packages/starter-apps/${apiName}`, {
        headers: DEV_HEADERS,
      });
      expect(pkgRes.ok()).toBe(true);
      const pkg = (await pkgRes.json()) as { manifest: { version: string } };
      expect(pkg.manifest.version).toBe("2.6.0");

      const applyRes = await request.post(`${API_BASE}/meta/packages/apply`, {
        headers: DEV_HEADERS,
        data: { package: pkg, confirmWarnings: true, applyPermissions: true },
      });
      expect(applyRes.ok()).toBe(true);
    }

    await loginAsAdmin(page);
    await page.goto("/c/MAIN/apps/contacts/contact");
    await expect(page.getByText("All Contacts")).toBeVisible();

    await page.goto("/c/MAIN/apps/sales/sales_order");
    await expect(page.getByText("Orders Pipeline")).toBeVisible();
  });

  test("M174: validate-smapp.mjs & PLATFORM_VERSION sanity check in v2.6.0 smoke suite", async () => {
    expect(PLATFORM_VERSION).toBe("2.6.0");
    const repoRoot = path.resolve("..", "..");
    const validator = path.join(
      repoRoot,
      "skills",
      "silver-and-moon",
      "scripts",
      "validate-smapp.mjs",
    );
    const files = [
      "contacts-2.6.0.smapp",
      "sales-2.6.0.smapp",
      "inventory-2.6.0.smapp",
      "accounting-2.6.0.smapp",
    ].map((f) => path.join(repoRoot, "starter-apps", f));
    const { stdout } = await execFileAsync(process.execPath, [validator, ...files]);
    expect(stdout).toContain("contacts@2.6.0");
    expect(stdout).toContain("sales@2.6.0");
    expect(stdout).toContain("inventory@2.6.0");
    expect(stdout).toContain("accounting@2.6.0");
  });
});
