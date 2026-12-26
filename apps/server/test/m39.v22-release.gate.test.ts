import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { PLATFORM_VERSION, type SmappPackage, SmappPackageSchema } from "@erp/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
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

describe("M39 Official starter-apps v2.2 Upgrade, Packaged Saved Views & Release Gate (D227-D230)", () => {
  let pg: TestDatabaseHandle;
  let db: DbClient;
  let companyId: string;
  let adminUserId: string;

  beforeAll(async () => {
    pg = await createTestDatabase();
    db = createDb(pg.connectionUri);

    const company = await db
      .selectFrom("_sys_companies")
      .select(["id"])
      .where("code", "=", "MAIN")
      .executeTakeFirst();
    if (company) {
      companyId = company.id;
    } else {
      const inserted = await db
        .insertInto("_sys_companies")
        .values({ code: "MAIN", name: "Main Company", is_active: true })
        .returning("id")
        .executeTakeFirstOrThrow();
      companyId = inserted.id;
    }

    const existingUser = await db
      .insertInto("_sys_users")
      .values({
        email: "m39-admin@example.com",
        display_name: "M39 Admin",
        password_hash: "test-hash-m39",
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

  it("D227: Export/import .smapp formatVersion: 2 round-trip preserves shared savedViews idempotently (does not wipe personal views)", async () => {
    const contactsPkg = readStarterPackage("contacts-2.4.0.smapp");

    // 1. Install contacts@2.4.0 (includes shared savedViews)
    const firstInstall = await applyAppPackage(
      db,
      { package: contactsPkg, confirmWarnings: true },
      { actorId: adminUserId },
    );
    expect(firstInstall.plan.mode).toBe("install");

    const contactModel = await db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("app_id", "=", firstInstall.install.appId)
      .where("api_name", "=", "contact")
      .executeTakeFirstOrThrow();

    // 2. Create a personal saved view (must NOT be exported or wiped on re-apply)
    await db
      .insertInto("_sys_saved_views")
      .values({
        company_id: companyId,
        model_id: contactModel.id,
        owner_user_id: adminUserId,
        scope: "personal",
        target_role: null,
        name: "My Personal Contacts",
        is_default: false,
        config: { viewMode: "table", sort: [{ field: "email", direction: "asc" }] },
      })
      .execute();

    // 3. Export package and verify only shared views are exported
    const exported = await exportAppPackage(db, firstInstall.install.appId, {
      version: "2.4.0",
    });
    expect(exported.package.formatVersion).toBe(2);
    expect(exported.package.savedViews).toBeDefined();
    expect(exported.package.savedViews?.some((v) => v.name === "All Contacts")).toBe(true);
    expect(exported.package.savedViews?.some((v) => v.name === "My Personal Contacts")).toBe(false);

    // 4. Re-apply exported package (idempotent upsert)
    await applyAppPackage(
      db,
      { package: exported.package, confirmWarnings: true },
      { actorId: adminUserId },
    );

    const sharedRows = await db
      .selectFrom("_sys_saved_views")
      .select(["name", "scope"])
      .where("model_id", "=", contactModel.id)
      .where("scope", "=", "company")
      .where("name", "=", "All Contacts")
      .execute();
    expect(sharedRows).toHaveLength(1);

    const personalRows = await db
      .selectFrom("_sys_saved_views")
      .select(["name", "scope"])
      .where("model_id", "=", contactModel.id)
      .where("scope", "=", "personal")
      .where("name", "=", "My Personal Contacts")
      .execute();
    expect(personalRows).toHaveLength(1);
  });

  it("D228: All 4 starter-apps/*-2.4.0.smapp pass SmappPackageSchema validation with version 2.4.0, displayTemplate, widgets, and savedViews", () => {
    for (const fileName of STARTER_FILES) {
      const pkg = readStarterPackage(fileName);
      expect(pkg.formatVersion).toBe(2);
      expect(pkg.manifest.version).toBe("2.4.0");
      expect(pkg.manifest.minPlatformVersion).toBe("2.4.0");
      expect(pkg.models.some((m) => Boolean(m.settings?.displayTemplate))).toBe(true);
      expect(
        pkg.models.some((m) =>
          m.fields.some((f) => f.type === "image" || f.type === "file" || Boolean(f.config.widget)),
        ),
      ).toBe(true);
      expect(pkg.savedViews && pkg.savedViews.length > 0).toBe(true);
    }
  });

  it("D229: Install all 4 v2.4.0 starter apps cleanly via applyAppPackage into a fresh Postgres database", async () => {
    // Topological order: contacts (already installed in D227) -> products -> sales -> accounting -> inventory
    const remainingOrder = [
      "products-2.4.0.smapp",
      "sales-2.4.0.smapp",
      "accounting-2.4.0.smapp",
      "inventory-2.4.0.smapp",
    ] as const;

    for (const fileName of remainingOrder) {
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

  it("D230: PLATFORM_VERSION === '2.4.0' and validate-smapp.mjs passes on all 4 starter apps", async () => {
    expect(PLATFORM_VERSION).toBe("2.4.0");
    const fullPaths = STARTER_FILES.map((f) => path.join(STARTER_DIR, f));
    const { stdout } = await execFileAsync(process.execPath, [VALIDATOR_PATH, ...fullPaths]);
    for (const fileName of STARTER_FILES) {
      expect(stdout).toContain(`OK   ${path.join(STARTER_DIR, fileName)}`);
    }
  });
});
