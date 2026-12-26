import { SmappPackageSchema } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { compileCustomViewTs } from "../src/custom-views/compiler.js";
import { CustomViewError } from "../src/custom-views/errors.js";
import { CustomViewService } from "../src/custom-views/service.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { getModelWithFields } from "../src/metadata/repository.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { getStarterAppPackage } from "../src/packages/starter-apps.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const APP_ORIGIN = "http://localhost:5173";

describe("M67 Track A — Custom Views v2 & Official POS Starter App (D345–D349)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let service: CustomViewService;
  let adminCookie: string;
  let userCookie: string;
  let adminId: string;
  let testAppId: string;

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m67@example.com",
      displayName: "Admin M67",
      password: "Password123!",
      roles: ["admin"],
    });
    adminId = admin.id;
    await userService.createUser({
      email: "user-m67@example.com",
      displayName: "User M67",
      password: "Password123!",
      roles: ["user"],
    });

    app = await buildApp({
      db,
      appOrigin: APP_ORIGIN,
      enableDevAuth: false,
      scryptN: 1024,
      logLevel: "silent",
    });
    await app.ready();
    service = new CustomViewService(db);

    const adminLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "admin-m67@example.com", password: "Password123!" },
    });
    expect(adminLogin.statusCode).toBe(200);
    adminCookie = String(adminLogin.headers["set-cookie"]).split(";")[0] ?? "";

    const userLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "user-m67@example.com", password: "Password123!" },
    });
    expect(userLogin.statusCode).toBe(200);
    userCookie = String(userLogin.headers["set-cookie"]).split(";")[0] ?? "";

    const createAppRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: { apiName: "cv2_demo", label: "CV2 Demo" },
    });
    expect(createAppRes.statusCode).toBe(201);
    const createdAppBody = createAppRes.json<{ id: string }>();
    testAppId = createdAppBody.id;

    // Mark installed so /data/catalog and /runtime expose it
    await db
      .updateTable("_sys_apps")
      .set({ installed_state: "installed" })
      .where("id", "=", testAppId)
      .execute();
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await dbHandle.stop();
  });

  it("D345: TSX compilation lowers JSX to sm.ui.h / sm.ui.Fragment and rejects invalid JSX", async () => {
    const validTsx = `
      const App = () => (
        <>
          <div className="hello">Hello POS</div>
        </>
      );
      sm.ui.mount(App, document.getElementById("root"));
    `;
    const compiled = await compileCustomViewTs(validTsx);
    expect(compiled).toContain("sm.ui.h");
    expect(compiled).toContain("sm.ui.Fragment");

    const plainTs = `const greet = (n: string): string => "hi " + n; greet("world");`;
    const compiledPlain = await compileCustomViewTs(plainTs);
    expect(compiledPlain).toContain("greet");

    let caught: unknown;
    try {
      await compileCustomViewTs(`const Broken = () => <div><span>unclosed</div>;`);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(CustomViewError);
    const cvErr = caught as CustomViewError;
    expect(cvErr.code).toBe("COMPILE_ERROR");
    expect(cvErr.statusCode).toBe(400);
  });

  it("D346: CRUD validates all 4 mountMode values, merged updates, and override conflicts", async () => {
    const pageView = await service.create(
      testAppId,
      {
        apiName: "standalone_page",
        label: "Standalone Page",
        mountMode: "page",
        sourceTs: `const x: number = 1;`,
      },
      adminId,
    );
    expect(pageView.mountMode).toBe("page");
    expect(pageView.targetModelApiName).toBeNull();
    expect(pageView.targetViewType).toBeNull();

    const modelView = await service.create(
      testAppId,
      {
        apiName: "order_kanban_v2",
        label: "Order Board",
        mountMode: "model_view",
        targetModelApiName: "demo_order",
        sourceTs: `const V = () => <div>Board</div>;`,
      },
      adminId,
    );
    expect(modelView.mountMode).toBe("model_view");
    expect(modelView.targetModelApiName).toBe("demo_order");
    expect(modelView.targetViewType).toBeNull();

    const widgetView = await service.create(
      testAppId,
      {
        apiName: "order_totals_widget",
        label: "Order Totals",
        mountMode: "form_widget",
        targetModelApiName: "demo_order",
        allowedRoles: ["admin"],
        sourceTs: `const W = () => <section>Totals</section>;`,
      },
      adminId,
    );
    expect(widgetView.mountMode).toBe("form_widget");
    expect(widgetView.targetModelApiName).toBe("demo_order");

    const overrideView = await service.create(
      testAppId,
      {
        apiName: "order_list_override",
        label: "Custom Order List",
        mountMode: "view_override",
        targetModelApiName: "demo_order",
        targetViewType: "list",
        sourceTs: `const L = () => <div>List</div>;`,
      },
      adminId,
    );
    expect(overrideView.mountMode).toBe("view_override");
    expect(overrideView.targetModelApiName).toBe("demo_order");
    expect(overrideView.targetViewType).toBe("list");

    // Reject conflicting enabled view_override for same model + view type
    await expect(
      service.create(
        testAppId,
        {
          apiName: "order_list_override_dup",
          label: "Dup List",
          mountMode: "view_override",
          targetModelApiName: "demo_order",
          targetViewType: "list",
          sourceTs: "",
        },
        adminId,
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: "NAME_TAKEN" });

    // Reject invalid mountMode combinations
    await expect(
      service.create(
        testAppId,
        { apiName: "bad_page", label: "Bad", mountMode: "page", targetModelApiName: "demo_order" },
        adminId,
      ),
    ).rejects.toThrow();

    await expect(
      service.create(
        testAppId,
        { apiName: "bad_mv", label: "Bad", mountMode: "model_view" },
        adminId,
      ),
    ).rejects.toThrow();

    await expect(
      service.create(
        testAppId,
        {
          apiName: "bad_ov",
          label: "Bad",
          mountMode: "view_override",
          targetModelApiName: "demo_order",
        },
        adminId,
      ),
    ).rejects.toThrow();

    // Reject invalid merged state on update
    await expect(
      service.update(pageView.id, { mountMode: "form_widget" }, adminId),
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_INPUT" });

    // Disable override -> another override on same target succeeds
    await service.update(overrideView.id, { enabled: false }, adminId);
    const replacement = await service.create(
      testAppId,
      {
        apiName: "order_list_override_v2",
        label: "Custom Order List V2",
        mountMode: "view_override",
        targetModelApiName: "demo_order",
        targetViewType: "list",
        sourceTs: `export default function ListV2() { return <div>List V2</div>; }`,
      },
      adminId,
    );
    expect(replacement.targetViewType).toBe("list");
  });

  it("D347: /data/catalog and runtime expose mountMode, targetModelApiName, targetViewType filtered by role", async () => {
    const adminCatalog = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { cookie: adminCookie },
    });
    expect(adminCatalog.statusCode).toBe(200);
    const adminApps = adminCatalog.json<{
      apps: Array<{
        apiName: string;
        customViews?: Array<{
          apiName: string;
          mountMode: string;
          targetModelApiName: string | null;
          targetViewType: string | null;
        }>;
      }>;
    }>().apps;
    const adminDemoApp = adminApps.find((a) => a.apiName === "cv2_demo");
    expect(adminDemoApp?.customViews?.map((v) => v.apiName)).toEqual([
      "order_kanban_v2",
      "order_list_override_v2",
      "order_totals_widget",
      "standalone_page",
    ]);
    const listOverride = adminDemoApp?.customViews?.find(
      (v) => v.apiName === "order_list_override_v2",
    );
    expect(listOverride?.mountMode).toBe("view_override");
    expect(listOverride?.targetModelApiName).toBe("demo_order");
    expect(listOverride?.targetViewType).toBe("list");

    // Non-admin should NOT see admin-only widget
    const userCatalog = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { cookie: userCookie },
    });
    expect(userCatalog.statusCode).toBe(200);
    const userDemoApp = userCatalog
      .json<{
        apps: Array<{ apiName: string; customViews?: Array<{ apiName: string }> }>;
      }>()
      .apps.find((a) => a.apiName === "cv2_demo");
    expect(userDemoApp?.customViews?.map((v) => v.apiName)).not.toContain("order_totals_widget");

    // Runtime endpoint returns compiled view with mount metadata
    const runtimeView = await service.getRuntimeView("cv2_demo", "order_list_override_v2", [
      "admin",
    ]);
    expect(runtimeView.mountMode).toBe("view_override");
    expect(runtimeView.targetModelApiName).toBe("demo_order");
    expect(runtimeView.targetViewType).toBe("list");
    expect(runtimeView.compiledJs).toContain("sm.ui.h");
  });

  it("D348: .smapp export and apply round-trip preserves custom view v2 mount fields", async () => {
    const exported = await exportAppPackage(db, testAppId, { version: "1.0.0" });
    const parsed = SmappPackageSchema.parse(exported.package);
    const exportedOv = parsed.customViews?.find((v) => v.apiName === "order_list_override_v2");
    expect(exportedOv).toBeDefined();
    expect(exportedOv?.mountMode).toBe("view_override");
    expect(exportedOv?.targetModelApiName).toBe("demo_order");
    expect(exportedOv?.targetViewType).toBe("list");

    // Re-apply into a second clean app
    const clonedPkg = SmappPackageSchema.parse({
      ...parsed,
      manifest: {
        ...parsed.manifest,
        apiName: "cv2_demo_clone",
        label: "CV2 Demo Clone",
      },
    });
    await applyAppPackage(db, { package: clonedPkg, confirmWarnings: true });

    const cloneViews = await service.getRuntimeView("cv2_demo_clone", "order_list_override_v2", [
      "admin",
    ]);
    expect(cloneViews.mountMode).toBe("view_override");
    expect(cloneViews.targetModelApiName).toBe("demo_order");
    expect(cloneViews.targetViewType).toBe("list");
  });

  it("D349: Official pos-2.4.0.smapp installs after contacts + products + sales + accounting + inventory, extends sales.product, and registers TSX views", async () => {
    const contactsPkg = getStarterAppPackage("contacts");
    const productsPkg = getStarterAppPackage("products");
    const salesPkg = getStarterAppPackage("sales");
    const accountingPkg = getStarterAppPackage("accounting");
    const inventoryPkg = getStarterAppPackage("inventory");
    const posPkg = getStarterAppPackage("pos");

    expect(posPkg.manifest.version).toBe("2.4.0");
    expect(posPkg.modelExtensions?.length).toBeGreaterThanOrEqual(1);
    expect(posPkg.customViews?.map((v) => v.apiName)).toEqual(["pos_register", "session_summary"]);

    await applyAppPackage(db, { package: contactsPkg });
    await applyAppPackage(db, { package: productsPkg });
    await applyAppPackage(db, { package: salesPkg });
    await applyAppPackage(db, { package: accountingPkg });
    await applyAppPackage(db, { package: inventoryPkg });
    await applyAppPackage(db, { package: posPkg });

    // Verify sales.product received extended fields from pos
    const salesApp = await db
      .selectFrom("_sys_apps")
      .select("id")
      .where("api_name", "=", "sales")
      .executeTakeFirstOrThrow();
    const productRow = await db
      .selectFrom("_sys_models")
      .select("id")
      .where("app_id", "=", salesApp.id)
      .where("api_name", "=", "product")
      .executeTakeFirstOrThrow();
    const productModel = await getModelWithFields(db, productRow.id);
    expect(productModel).not.toBeNull();
    const fieldNames = productModel?.fields.map((f) => f.apiName) ?? [];
    expect(fieldNames).toContain("barcode");
    expect(fieldNames).toContain("available_in_pos");

    // Verify both TSX views are compiled and served with correct mount modes
    const posRegister = await service.getRuntimeView("pos", "pos_register", ["user"]);
    expect(posRegister.mountMode).toBe("page");
    expect(posRegister.fullScreen).toBe(true);
    expect(posRegister.compiledJs).toContain("sm.ui.h");
    expect(posRegister.compiledJs).toContain("mount(PosRegisterApp");

    const sessionSummary = await service.getRuntimeView("pos", "session_summary", ["user"]);
    expect(sessionSummary.mountMode).toBe("form_widget");
    expect(sessionSummary.targetModelApiName).toBe("pos_session");
    expect(sessionSummary.compiledJs).toContain("sm.aggregate.query");
  });
});
