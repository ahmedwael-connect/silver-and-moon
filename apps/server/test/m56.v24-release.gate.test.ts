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

describe("M56 Silver & Moon v2.4.0 Release Gate (D269-D271)", () => {
  let pg: TestDatabaseHandle;
  let db: DbClient;
  let adminUserId: string;

  beforeAll(async () => {
    pg = await createTestDatabase();
    db = createDb(pg.connectionUri);

    const existingUser = await db
      .insertInto("_sys_users")
      .values({
        email: "m56-admin@example.com",
        display_name: "M56 Admin",
        password_hash: "test-hash-m56",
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

  it("D269: All 4 starter-apps/*-2.4.0.smapp pass SmappPackageSchema with version 2.4.0, multi-track workflows, rollup formulas, defaultDashboardName, and customViews", () => {
    for (const fileName of STARTER_FILES) {
      const pkg = readStarterPackage(fileName);
      expect(pkg.formatVersion).toBe(2);
      expect(pkg.manifest.version).toBe("2.4.0");
      expect(pkg.manifest.minPlatformVersion).toBe("2.4.0");
    }

    const salesPkg = readStarterPackage("sales-2.4.0.smapp");
    expect(salesPkg.manifest.defaultDashboardName).toBe("sales_overview");
    expect(salesPkg.dashboards.some((d) => d.name === "sales_overview")).toBe(true);

    const productModel = salesPkg.models.find((m) => m.apiName === "product");
    const ordersBtn = productModel?.settings?.statButtons?.find(
      (sb) => sb.modelApiName === "sales_order" && sb.filterFieldApiName === "product_id",
    );
    expect(ordersBtn?.metric).toBe("sum");
    expect(ordersBtn?.metricField).toBe("total");
    expect(ordersBtn?.accent).toBe("emerald");
    expect(ordersBtn?.domain).toBeDefined();

    const salesOrderModel = salesPkg.models.find((m) => m.apiName === "sales_order");
    expect(
      salesOrderModel?.fields.some((f) => f.apiName === "order_lines" && f.type === "one_to_many"),
    ).toBe(true);
    expect(
      salesOrderModel?.fields.some(
        (f) => f.apiName === "line_count" && f.config.formula === "countLines(order_lines)",
      ),
    ).toBe(true);
    expect(
      salesOrderModel?.fields.some(
        (f) =>
          f.apiName === "lines_total" && f.config.formula === "sumLines(order_lines, line_total)",
      ),
    ).toBe(true);

    const deliveryWf = salesPkg.workflows.find(
      (w) => w.modelApiName === "sales_order" && w.fieldApiName === "delivery_status",
    );
    expect(deliveryWf?.showInForm).toBe(false);
    expect(
      salesPkg.workflows.filter((w) => w.modelApiName === "sales_order").length,
    ).toBeGreaterThanOrEqual(2);

    const posView = salesPkg.customViews?.find((cv) => cv.apiName === "pos_terminal");
    expect(posView?.fullScreen).toBe(true);
    expect(posView?.sourceTs).toContain("window.sm");
  });

  it("D270: Install all 4 v2.4.0 starter apps cleanly into Postgres via applyAppPackage", async () => {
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

  it("D271: PLATFORM_VERSION === '2.4.0' and validate-smapp.mjs passes on all 4 *-2.4.0.smapp packages", async () => {
    expect(PLATFORM_VERSION).toBe("2.4.0");
    const fullPaths = STARTER_FILES.map((f) => path.join(STARTER_DIR, f));
    const { stdout } = await execFileAsync(process.execPath, [VALIDATOR_PATH, ...fullPaths]);
    for (const fileName of STARTER_FILES) {
      expect(stdout).toContain(`OK   ${path.join(STARTER_DIR, fileName)}`);
    }
  });
});
