import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { PLATFORM_VERSION } from "@erp/shared";
import { expect, test } from "@playwright/test";

const execFileAsync = promisify(execFile);

test.describe("M49 v2.3.0 Release E2E Gate (M194)", () => {
  test("M194: v2.4.0 release smoke check — PLATFORM_VERSION === '2.4.0' and validate-smapp.mjs passes on all 4 *-2.4.0.smapp packages", async () => {
    expect(PLATFORM_VERSION).toBe("2.4.0");
    const repoRoot = path.resolve("..", "..");
    const validator = path.join(
      repoRoot,
      "skills",
      "silver-and-moon",
      "scripts",
      "validate-smapp.mjs",
    );
    const files = [
      "contacts-2.4.0.smapp",
      "sales-2.4.0.smapp",
      "inventory-2.4.0.smapp",
      "accounting-2.4.0.smapp",
    ].map((f) => path.join(repoRoot, "starter-apps", f));
    const { stdout } = await execFileAsync(process.execPath, [validator, ...files]);
    expect(stdout).toContain("contacts@2.4.0");
    expect(stdout).toContain("sales@2.4.0");
    expect(stdout).toContain("inventory@2.4.0");
    expect(stdout).toContain("accounting@2.4.0");
  });
});
