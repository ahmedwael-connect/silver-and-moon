import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { PLATFORM_VERSION, type SmappPackage, SmappPackageSchema } from "@erp/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const STARTER_DIR = path.join(REPO_ROOT, "starter-apps");
const VALIDATOR_PATH = path.join(
  REPO_ROOT,
  "skills",
  "silver-and-moon",
  "scripts",
  "validate-smapp.mjs",
);

const STARTER_FILES = [
  "contacts-2.4.0.smapp",
  "sales-2.4.0.smapp",
  "inventory-2.4.0.smapp",
  "accounting-2.4.0.smapp",
] as const;

function readStarterPackage(fileName: string): SmappPackage {
  const raw = JSON.parse(fs.readFileSync(path.join(STARTER_DIR, fileName), "utf8")) as unknown;
  return SmappPackageSchema.parse(raw);
}

describe("M49 Silver & Moon v2.3.0 Release Gate (D246-D248)", () => {
  let pg: TestDatabaseHandle;
  let db: DbClient;
  let adminUserId: string;

  beforeAll(async () => {
    pg = await createTestDatabase();
    db = createDb(pg.connectionUri);

    const existingUser = await db
      .insertInto("_sys_users")
      .values({
        email: "m49-admin@example.com",
        display_name: "M49 Admin",
        password_hash: "test-hash-m49",
        is_active: true,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await db
      .insertInto("_sys_user_roles")
      .values({ user_id: existingUser.id, role: "admin" })
      .execute();
    adminUserId = existingUser.id;
  }, 60_000);

  afterAll(async () => {
    await db.destroy();
    await pg.stop();
  });

  it("D246: All 4 starter-apps/*-2.4.0.smapp pass SmappPackageSchema with version 2.4.0, formulas, uiConditions, and LunarScript v4 scripts", () => {
    let totalFormulas = 0;
    let totalUiConditions = 0;

    for (const fileName of STARTER_FILES) {
      const pkg = readStarterPackage(fileName);
      expect(pkg.formatVersion).toBe(2);
      expect(pkg.manifest.version).toBe("2.4.0");
      expect(pkg.manifest.minPlatformVersion).toBe("2.4.0");
      expect(typeof pkg.manifest.iconConfig?.pinned).toBe("boolean");

      for (const model of pkg.models) {
        for (const field of model.fields) {
          if (typeof field.config.formula === "string") totalFormulas += 1;
          if (field.config.uiConditions !== undefined) totalUiConditions += 1;
        }
      }
    }

    expect(totalFormulas).toBeGreaterThanOrEqual(6);
    expect(totalUiConditions).toBeGreaterThanOrEqual(4);

    const salesPkg = readStarterPackage("sales-2.4.0.smapp");
    const v4Script = salesPkg.scripts.find((s) => s.name === "summarize_order_v4");
    expect(v4Script?.sourceTs).toContain("calc.sum(");
    expect(v4Script?.sourceTs).toContain("lines(");
    expect(v4Script?.sourceTs).toContain("ui.toast(");

    const invPkg = readStarterPackage("inventory-2.4.0.smapp");
    const invScript = invPkg.scripts.find((s) => s.name === "log_move_summary_v4");
    expect(invScript?.sourceTs).toContain("rel(");
    expect(invScript?.sourceTs).toContain("chatter.note(");

    const acctPkg = readStarterPackage("accounting-2.4.0.smapp");
    const acctScript = acctPkg.scripts.find((s) => s.name === "post_invoice_v4");
    expect(acctScript?.sourceTs).toContain("workflow.go(");
    expect(acctScript?.sourceTs).toContain("calc.round(");
  });

  it("D247: Install all 4 v2.4.0 starter apps cleanly into Postgres via applyAppPackage", async () => {
    const installOrder = [
      "contacts-2.4.0.smapp",
      "products-2.4.0.smapp",
      "sales-2.4.0.smapp",
      "accounting-2.4.0.smapp",
      "inventory-2.4.0.smapp",
    ] as const;

    for (const fileName of installOrder) {
      const pkg = readStarterPackage(fileName);
      const res = await applyAppPackage(
        db,
        { package: pkg, confirmWarnings: true },
        { actorId: adminUserId },
      );
      expect(res.install.packageVersion).toBe("2.4.0");
      expect(res.plan.blockers).toEqual([]);
    }

    const installedApps = await db
      .selectFrom("_sys_apps")
      .select(["api_name", "version"])
      .where("api_name", "in", ["contacts", "sales", "inventory", "accounting"])
      .execute();
    expect(installedApps).toHaveLength(4);
    for (const appRow of installedApps) {
      expect(appRow.version).toBe("2.4.0");
    }
  }, 60_000);

  it("D248: PLATFORM_VERSION === '2.4.0' and validate-smapp.mjs passes on all 4 *-2.4.0.smapp packages", async () => {
    expect(PLATFORM_VERSION).toBe("2.4.0");
    const fullPaths = STARTER_FILES.map((f) => path.join(STARTER_DIR, f));
    const { stdout } = await execFileAsync(process.execPath, [VALIDATOR_PATH, ...fullPaths]);
    for (const fileName of STARTER_FILES) {
      expect(stdout).toContain(`OK   ${path.join(STARTER_DIR, fileName)}`);
    }
  });
});
