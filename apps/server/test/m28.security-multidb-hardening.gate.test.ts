import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { PLATFORM_VERSION } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ActionExecutor } from "../src/actions/executor.js";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { UserService } from "../src/auth/users.js";
import { ChatterService } from "../src/chatter/service.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { RecordService } from "../src/data/service.js";
import { createDataDb, createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { DbPoolRegistry, deriveDbAdminUrl } from "../src/db/pool-registry.js";
import { withCompanyDbContext } from "../src/db/rls.js";
import { JobService } from "../src/jobs/service.js";
import { JobWorker } from "../src/jobs/worker.js";
import { MetadataService } from "../src/metadata/service.js";
import { ScriptDispatcher } from "../src/scripting/dispatcher.js";
import { AppSecretsService } from "../src/scripting/secrets.js";
import { ScriptService } from "../src/scripting/service.js";
import { AppSettingsService } from "../src/settings/service.js";
import { WizardExecutor } from "../src/wizards/executor.js";
import { WorkflowExecutor } from "../src/workflows/executor.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const execFileAsync = promisify(execFile);

const MASTER_PASSWORD = "super-secret-master-pw-123";
const TENANT_DB = "m28_tenant_one";
const FILTERED_OUT_DB = "m28_hidden_db";

async function dropDatabaseIfExists(adminUri: string, dbName: string): Promise<void> {
  const client = new Client({ connectionString: adminUri });
  await client.connect();
  try {
    await client.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [dbName],
    );
    await client.query(`DROP DATABASE IF EXISTS "${dbName}"`);
  } finally {
    await client.end();
  }
}

async function createAppUserConnectionUri(adminConnectionUri: string): Promise<string> {
  const parsed = new URL(adminConnectionUri);
  const superClient = new Client({ connectionString: adminConnectionUri });
  await superClient.connect();
  try {
    await superClient.query("SELECT pg_advisory_lock(7357024)");
    try {
      await superClient.query(`
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
            ALTER ROLE "sm_app_user" WITH LOGIN PASSWORD 'sm_app_pass';
          END IF;
        END
        $$;
      `);
    } finally {
      await superClient.query("SELECT pg_advisory_unlock(7357024)");
    }
  } finally {
    await superClient.end();
  }
  parsed.username = "sm_app_user";
  parsed.password = "sm_app_pass";
  return parsed.toString();
}

describe("M28 Critical Security, Multi-DB Isolation, RLS & Production Boot (D181–D188)", () => {
  let container: TestDatabaseHandle;
  let connectionUri: string;
  let appConnectionUri: string;
  let adminUri: string;
  let db: DbClient;
  let dataDb: DbClient;

  beforeAll(async () => {
    container = await createTestDatabase();
    connectionUri = container.getConnectionUri();
    adminUri = deriveDbAdminUrl(connectionUri);
    db = createDb(connectionUri);
    await runMigrations(db);
    appConnectionUri = await createAppUserConnectionUri(connectionUri);
    const parsedDataDb = createDataDb(appConnectionUri);
    if (!parsedDataDb) {
      throw new Error("Expected createDataDb to return a client");
    }
    dataDb = parsedDataDb;
  });

  afterAll(async () => {
    await dataDb?.destroy();
    await db?.destroy();
    await dropDatabaseIfExists(adminUri, TENANT_DB);
    await dropDatabaseIfExists(adminUri, FILTERED_OUT_DB);
    await container?.stop();
  });

  it("D181: packages/shared exports dist/index.js as default and node resolves @erp/shared without --conditions=production", async () => {
    const sharedPkg = JSON.parse(
      readFileSync(resolve(process.cwd(), "../../packages/shared/package.json"), "utf8"),
    ) as {
      main: string;
      types: string;
      exports: Record<string, Record<string, string>>;
    };
    expect(sharedPkg.main).toBe("./dist/index.js");
    expect(sharedPkg.types).toBe("./dist/index.d.ts");
    expect(sharedPkg.exports["."]?.default).toBe("./dist/index.js");
    expect(sharedPkg.exports["."]?.types).toBe("./dist/index.d.ts");
    expect(sharedPkg.exports["./routes"]?.default).toBe("./dist/routes.js");

    const serverPkg = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(serverPkg.scripts.start).toBe("node dist/index.js");

    const { stdout } = await execFileAsync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "import('@erp/shared').then(m => process.stdout.write(m.PLATFORM_VERSION))",
      ],
      { cwd: process.cwd() },
    );
    expect(stdout).toBe(PLATFORM_VERSION);
  });

  it("D182: /db/manager/create updates MAIN company in-place (companyCount=1), /db/list caches, and logout clears sm_db", async () => {
    await dropDatabaseIfExists(adminUri, TENANT_DB);
    const app: FastifyInstance = await buildApp({
      db,
      dataDb,
      databaseUrl: connectionUri,
      dataDatabaseUrl: appConnectionUri,
      dbManagerEnabled: true,
      dbMasterPassword: MASTER_PASSWORD,
      dbAdminUrl: adminUri,
      appOrigin: "http://localhost:5173",
      scryptN: 1024,
      logLevel: "silent",
    });

    try {
      const createRes = await app.inject({
        method: "POST",
        url: "/db/manager/create",
        payload: {
          masterPassword: MASTER_PASSWORD,
          dbName: TENANT_DB,
          companyName: "Acme Holdings",
          companyCode: "ACME",
          adminEmail: "admin@acme.test",
          adminPassword: "StrongPassword123!",
        },
      });
      expect(createRes.statusCode).toBe(201);
      const createdBody = createRes.json() as {
        database: { name: string; companyCount: number; userCount: number };
      };
      expect(createdBody.database.companyCount).toBe(1);
      expect(createdBody.database.userCount).toBe(1);

      const tenantDb = createDb(new URL(`/${TENANT_DB}`, connectionUri).toString());
      try {
        const companies = await tenantDb
          .selectFrom("_sys_companies")
          .select(["code", "name"])
          .execute();
        expect(companies).toEqual([{ code: "ACME", name: "Acme Holdings" }]);
      } finally {
        await tenantDb.destroy();
      }

      const listRes = await app.inject({ method: "GET", url: "/db/list" });
      expect(listRes.statusCode).toBe(200);
      const listBody = listRes.json() as { databases: string[] };
      expect(listBody.databases).toContain(TENANT_DB);

      const loginRes = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: {
          email: "admin@acme.test",
          password: "StrongPassword123!",
          database: TENANT_DB,
        },
      });
      expect(loginRes.statusCode).toBe(200);
      const cookieHeader = loginRes.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
      expect(cookieHeader).toContain(`sm_db=${TENANT_DB}`);

      const logoutRes = await app.inject({
        method: "POST",
        url: "/auth/logout",
        headers: {
          cookie: cookieHeader,
          origin: "http://localhost:5173",
        },
      });
      expect(logoutRes.statusCode).toBe(200);
      const clearedSmDb = logoutRes.cookies.find((c) => c.name === "sm_db");
      expect(clearedSmDb?.value).toBe("");
    } finally {
      await app.close();
    }
  });

  it("D183: invalid/filtered sm_db never allocates a pool, dataDb routes per-tenant, and CSRF allows valid tenant subdomains", async () => {
    await dropDatabaseIfExists(adminUri, FILTERED_OUT_DB);
    const adminClient = new Client({ connectionString: adminUri });
    await adminClient.connect();
    try {
      await adminClient.query(`CREATE DATABASE "${FILTERED_OUT_DB}"`);
    } finally {
      await adminClient.end();
    }

    const poolRegistry = new DbPoolRegistry({
      defaultDb: db,
      defaultDataDb: dataDb,
      baseDatabaseUrl: connectionUri,
      baseDataDatabaseUrl: appConnectionUri,
      maxTenants: 8,
    });

    const app = await buildApp({
      db,
      dataDb,
      databaseUrl: connectionUri,
      dataDatabaseUrl: appConnectionUri,
      poolRegistry,
      dbManagerEnabled: true,
      dbMasterPassword: MASTER_PASSWORD,
      dbAdminUrl: adminUri,
      dbFilter: `^(?!${FILTERED_OUT_DB}$).*`,
      dbSubdomainRouting: true,
      appOrigin: "https://erp.example.com",
      scryptN: 1024,
      logLevel: "silent",
    });

    try {
      // Unknown DB cookie must NOT allocate a pool
      const badCookieRes = await app.inject({
        method: "GET",
        url: "/health",
        headers: { cookie: "sm_db=does_not_exist_xyz" },
      });
      expect(badCookieRes.statusCode).toBe(200);
      expect(poolRegistry.getTrackedTenantNames()).not.toContain("does_not_exist_xyz");

      // Filtered-out DB must NOT allocate a pool
      const filteredRes = await app.inject({
        method: "GET",
        url: "/health",
        headers: { cookie: `sm_db=${FILTERED_OUT_DB}` },
      });
      expect(filteredRes.statusCode).toBe(200);
      expect(poolRegistry.getTrackedTenantNames()).not.toContain(FILTERED_OUT_DB);

      // Login to TENANT_DB via subdomain origin (CSRF allowed for valid tenant subdomain)
      const loginRes = await app.inject({
        method: "POST",
        url: "/auth/login",
        headers: {
          host: `${TENANT_DB}.erp.example.com`,
          origin: `https://${TENANT_DB}.erp.example.com`,
        },
        payload: {
          email: "admin@acme.test",
          password: "StrongPassword123!",
          database: TENANT_DB,
        },
      });
      expect(loginRes.statusCode).toBe(200);
      const cookieHeader = loginRes.cookies.map((c) => `${c.name}=${c.value}`).join("; ");

      // Mutating CSRF check: valid tenant subdomain origin passes
      const logoutAllValid = await app.inject({
        method: "POST",
        url: "/auth/logout-all",
        headers: {
          host: `${TENANT_DB}.erp.example.com`,
          origin: `https://${TENANT_DB}.erp.example.com`,
          cookie: cookieHeader,
        },
      });
      expect(logoutAllValid.statusCode).toBe(200);

      // Mutating CSRF check: bogus subdomain origin is rejected with 403 CSRF_REJECTED
      const login2 = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: {
          email: "admin@acme.test",
          password: "StrongPassword123!",
          database: TENANT_DB,
        },
      });
      const cookie2 = login2.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
      const bogusCsrf = await app.inject({
        method: "POST",
        url: "/auth/logout",
        headers: {
          host: `${TENANT_DB}.erp.example.com`,
          origin: "https://bogus_sub.erp.example.com",
          cookie: cookie2,
        },
      });
      expect(bogusCsrf.statusCode).toBe(403);
      expect((bogusCsrf.json() as { error: { code: string } }).error.code).toBe("CSRF_REJECTED");

      // Per-tenant dataDb routing returns tenant dataDb pool
      const tenantDataDb = poolRegistry.getDataDb(TENANT_DB);
      expect(tenantDataDb).toBeDefined();
      expect(tenantDataDb).not.toBe(dataDb);
    } finally {
      await app.close();
    }
  });

  it("D184: withCompanyDbContext guards RESET ROLE against 25P02, delete fast-path uses dataDb, and shared model hooks preserve companyId", async () => {
    const companies = new CompanyService(db);
    const meta = new MetadataService(db);
    const cache = new ModelRuntimeCache();
    const scripts = new ScriptService(db);

    const coA = await companies.createCompany({ name: "M28 Co A", code: "M28A" });
    const app = await meta.createApp({ apiName: "m28_shared_app", label: "M28 Shared App" });
    const noteModel = await meta.createModel(app.id, {
      apiName: "co_note",
      label: "Company Note",
      scope: "company",
      fields: [{ apiName: "title", label: "Title", type: "text", required: true, unique: false }],
    });
    const sharedModel = await meta.createModel(app.id, {
      apiName: "shared_tag",
      label: "Shared Tag",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true, unique: false }],
    });

    await db
      .insertInto("_sys_permissions")
      .values([
        {
          model_id: noteModel.id,
          role: "admin",
          can_create: true,
          can_read: true,
          can_update: true,
          can_delete: true,
        },
        {
          model_id: sharedModel.id,
          role: "admin",
          can_create: true,
          can_read: true,
          can_update: true,
          can_delete: true,
        },
      ])
      .execute();

    // 1. RESET ROLE guard against 25P02
    let caughtCode: string | undefined;
    try {
      await db.transaction().execute(async (outerTrx) => {
        await withCompanyDbContext({ db: outerTrx, companyId: coA.id }, async (innerTrx) => {
          await sql`SELECT * FROM nonexistent_table_25p02_test`.execute(innerTrx);
        });
      });
    } catch (err) {
      caughtCode =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code)
          : undefined;
    }
    expect(caughtCode).toBe("42P01");

    // 2. Shared model after_create hook preserves active companyId when creating a company-scoped record
    await scripts.createScript({
      appId: app.id,
      modelId: sharedModel.id,
      name: "shared_creates_company_note",
      label: "Shared Creates Company Note",
      trigger: "after_create",
      sourceTs: `
        db.create("m28_shared_app", "co_note", { title: "From shared: " + String(ctx.record.name) });
      `,
    });

    const dispatcher = new ScriptDispatcher(db, cache, { dataDb });
    const adminActor = { id: "dev-admin", roles: ["admin"] };
    const createdShared = await dispatcher.createRecordWithHooks({
      appApiName: "m28_shared_app",
      modelApiName: "shared_tag",
      body: { name: "Alpha" },
      actor: adminActor,
      companyId: coA.id,
      correlationId: "d184-shared",
    });
    expect(createdShared.name).toBe("Alpha");

    const records = new RecordService(db, cache, undefined, dataDb);
    const noteRt = await records.resolveRuntime("m28_shared_app", "co_note");
    const notes = await db
      .selectFrom(`a_${app.id}.m_${noteRt.modelId}` as never)
      .selectAll()
      .execute();
    expect(notes.length).toBe(1);

    // 3. deleteRecordWithHooks fast-path routes via dataDb
    await dispatcher.deleteRecordWithHooks({
      appApiName: "m28_shared_app",
      modelApiName: "co_note",
      id: String((notes[0] as { id: string }).id),
      actor: adminActor,
      companyId: coA.id,
      ifMatch: null,
      correlationId: "d184-del",
    });
    const notesAfter = await db
      .selectFrom(`a_${app.id}.m_${noteRt.modelId}` as never)
      .selectAll()
      .execute();
    expect(notesAfter.length).toBe(0);
  });

  it("D185: hooks under sm_app_user can call settings.get, orm.logNote, orm.scheduleActivity, roll back on abort(), with zero direct _sys_* privileges", async () => {
    const companies = new CompanyService(db);
    const meta = new MetadataService(db);
    const cache = new ModelRuntimeCache();
    const scripts = new ScriptService(db);
    const settingsService = new AppSettingsService(db);
    const users = new UserService(db, 1024);

    const co = await companies.createCompany({ name: "M28 Hook Co", code: "M28H" });
    const actorUser = await users.createUser({
      email: "hook-actor@m28.test",
      displayName: "Hook Actor",
      password: "StrongPassword123!",
      roles: ["admin"],
      companyIds: [co.id],
      defaultCompanyId: co.id,
    });
    const app = await meta.createApp({ apiName: "m28_hook_app", label: "M28 Hook App" });
    const order = await meta.createModel(app.id, {
      apiName: "order",
      label: "Order",
      scope: "company",
      fields: [{ apiName: "code", label: "Code", type: "text", required: true, unique: false }],
    });
    await db
      .insertInto("_sys_permissions")
      .values({
        model_id: order.id,
        role: "admin",
        can_create: true,
        can_read: true,
        can_update: true,
        can_delete: true,
      })
      .execute();

    await settingsService.createDefinition(app.id, {
      key: "note_prefix",
      label: "Note Prefix",
      fieldType: "text",
      defaultValue: "PREFIX",
    });

    // Verify sm_app_user still has ZERO direct SELECT/INSERT on protected _sys_* tables
    const privRes = await sql<{
      settings_def: boolean;
      chatter: boolean;
      activities: boolean;
    }>`
      SELECT
        has_table_privilege('sm_app_user', 'public._sys_setting_definitions', 'SELECT') AS settings_def,
        has_table_privilege('sm_app_user', 'public._sys_chatter_messages', 'INSERT') AS chatter,
        has_table_privilege('sm_app_user', 'public._sys_record_activities', 'INSERT') AS activities
    `.execute(db);
    expect(privRes.rows[0]).toEqual({
      settings_def: false,
      chatter: false,
      activities: false,
    });

    await scripts.createScript({
      appId: app.id,
      modelId: order.id,
      name: "hook_chatter_and_settings",
      label: "Hook Chatter and Settings",
      trigger: "after_create",
      sourceTs: `
        const prefix = settings.get("note_prefix");
        env.current.order.logNote(ctx.record.id, String(prefix) + ":" + String(ctx.record.code));
        env.current.order.scheduleActivity(ctx.record.id, {
          type: "todo",
          summary: "Follow up " + String(ctx.record.code),
        });
        if (ctx.record.code === "ABORT") {
          abort("ABORT_TEST", "Rollback requested");
        }
      `,
    });

    const dispatcher = new ScriptDispatcher(db, cache, { dataDb });
    const actor = { id: actorUser.id, roles: ["admin"] };

    const okOrder = await dispatcher.createRecordWithHooks({
      appApiName: "m28_hook_app",
      modelApiName: "order",
      body: { code: "ORD-1" },
      actor,
      companyId: co.id,
      correlationId: "d185-ok",
    });

    const chatterMsgs = await db
      .selectFrom("_sys_chatter_messages")
      .select(["body"])
      .where("record_id", "=", String(okOrder.id))
      .execute();
    expect(chatterMsgs.map((m) => m.body)).toContain("PREFIX:ORD-1");

    const acts = await db
      .selectFrom("_sys_record_activities")
      .select(["summary"])
      .where("record_id", "=", String(okOrder.id))
      .execute();
    expect(acts.map((a) => a.summary)).toContain("Follow up ORD-1");

    // Atomic rollback on abort()
    await expect(
      dispatcher.createRecordWithHooks({
        appApiName: "m28_hook_app",
        modelApiName: "order",
        body: { code: "ABORT" },
        actor,
        companyId: co.id,
        correlationId: "d185-abort",
      }),
    ).rejects.toThrow(/Rollback requested/);

    const abortedNotes = await db
      .selectFrom("_sys_chatter_messages")
      .select(["id"])
      .where("body", "=", "PREFIX:ABORT")
      .execute();
    expect(abortedNotes.length).toBe(0);
  });

  it("D186: WorkflowExecutor scrubs secrets in thrown errors and routes via dataDb; WizardExecutor routes via dataDb", async () => {
    const companies = new CompanyService(db);
    const meta = new MetadataService(db);
    const cache = new ModelRuntimeCache();
    const scripts = new ScriptService(db);
    const secrets = new AppSecretsService(db, "0123456789abcdef0123456789abcdef");

    const co = await companies.createCompany({ name: "M28 Wf Co", code: "M28W" });
    const app = await meta.createApp({ apiName: "m28_wf_app", label: "M28 Wf App" });
    const task = await meta.createModel(app.id, {
      apiName: "task",
      label: "Task",
      scope: "company",
      fields: [
        { apiName: "title", label: "Title", type: "text", required: true, unique: false },
        {
          apiName: "status",
          label: "Status",
          type: "select",
          required: true,
          unique: false,
          config: {
            options: [
              { value: "draft", label: "Draft" },
              { value: "done", label: "Done" },
            ],
          },
        },
      ],
    });
    await db
      .insertInto("_sys_permissions")
      .values({
        model_id: task.id,
        role: "admin",
        can_create: true,
        can_read: true,
        can_update: true,
        can_delete: true,
      })
      .execute();

    await secrets.upsertSecret(app.id, { name: "API_TOKEN", value: "super-secret-value-999" });
    const failScript = await scripts.createScript({
      appId: app.id,
      modelId: task.id,
      name: "wf_secret_leak",
      label: "WF Secret Leak",
      trigger: "action",
      sourceTs: `
        const tok = secrets.get("API_TOKEN");
        throw new Error("Boom with " + tok);
      `,
    });

    const statusField = task.fields.find((f) => f.apiName === "status");
    if (!statusField) {
      throw new Error("Expected status field on task model");
    }

    await db
      .insertInto("_sys_workflows")
      .values({
        id: "wf_m28_1",
        app_id: app.id,
        model_id: task.id,
        field_id: statusField.id,
        initial_state: "draft",
        transitions: JSON.stringify([
          {
            name: "finish",
            label: "Finish",
            fromStates: ["draft"],
            toState: "done",
            scriptId: failScript.id,
            allowedRoles: [],
          },
        ]) as unknown as [],
        locked_states: JSON.stringify([]) as unknown as string[],
        enabled: true,
      })
      .execute();
    cache.clear();

    const records = new RecordService(db, cache, undefined, dataDb);
    const created = await records.createRecord(
      "m28_wf_app",
      "task",
      { title: "T1", status: "draft" },
      "dev-admin",
      undefined,
      co.id,
    );

    const wfExecutor = new WorkflowExecutor(db, cache, undefined, secrets, undefined, dataDb);
    let thrownMsg = "";
    try {
      await wfExecutor.executeTransition({
        appApiName: "m28_wf_app",
        modelApiName: "task",
        recordId: String(created.id),
        transitionName: "finish",
        input: { confirmed: true },
        actor: { id: "dev-admin", roles: ["admin"] },
        companyId: co.id,
        ifMatch: null,
        correlationId: "d186-wf",
      });
    } catch (err) {
      thrownMsg = err instanceof Error ? err.message : String(err);
    }
    expect(thrownMsg).not.toContain("super-secret-value-999");
    expect(thrownMsg).toContain("[REDACTED]");

    // WizardExecutor runOnLoad routes via withCompanyDbContext(dataDb)
    const wizardExecutor = new WizardExecutor(db, cache, undefined, dataDb);
    const onLoadRes = await wizardExecutor.runOnLoad({
      appApiName: "m28_wf_app",
      modelApiName: "task",
      input: { values: { title: "X" }, recordId: String(created.id) },
      actor: { id: "dev-admin", roles: ["admin"] },
      companyId: co.id,
      correlationId: "d186-wiz",
    });
    expect(onLoadRes.updates).toEqual({});
  });

  it("D187: ActionExecutor enforces visibility_expr server-side; JobWorker denies deactivated or role-less actors with FORBIDDEN", async () => {
    const companies = new CompanyService(db);
    const meta = new MetadataService(db);
    const cache = new ModelRuntimeCache();
    const scripts = new ScriptService(db);
    const users = new UserService(db, 1024);

    const co = await companies.createCompany({ name: "M28 Sec Co", code: "M28S" });
    const app = await meta.createApp({ apiName: "m28_sec_app", label: "M28 Sec App" });
    const item = await meta.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "company",
      fields: [
        { apiName: "name", label: "Name", type: "text", required: true, unique: false },
        { apiName: "locked", label: "Locked", type: "boolean", required: false, unique: false },
      ],
    });
    await db
      .insertInto("_sys_permissions")
      .values({
        model_id: item.id,
        role: "admin",
        can_create: true,
        can_read: true,
        can_update: true,
        can_delete: true,
      })
      .execute();

    const actScript = await scripts.createScript({
      appId: app.id,
      modelId: item.id,
      name: "act_run",
      label: "Act Run",
      trigger: "action",
      sourceTs: `return { ok: true };`,
    });

    await db
      .insertInto("_sys_actions")
      .values({
        id: "act_m28_1",
        app_id: app.id,
        model_id: item.id,
        name: "unlock_only",
        label: "Only when unlocked",
        placement: "form",
        form_location: "bar",
        required_permission: "update",
        script_id: actScript.id,
        visibility_expr: "locked == false",
        allowed_roles: JSON.stringify([]) as unknown as string[],
        enabled: true,
        position: 0,
      })
      .execute();

    const records = new RecordService(db, cache, undefined, dataDb);
    const lockedRec = await records.createRecord(
      "m28_sec_app",
      "item",
      { name: "Locked Item", locked: true },
      "dev-admin",
      undefined,
      co.id,
    );

    const actionExecutor = new ActionExecutor(db, cache, undefined, undefined, undefined, dataDb);
    await expect(
      actionExecutor.executeAction({
        appApiName: "m28_sec_app",
        modelApiName: "item",
        recordId: String(lockedRec.id),
        actionName: "unlock_only",
        input: { confirmed: true },
        actor: { id: "dev-admin", roles: ["admin"] },
        companyId: co.id,
        correlationId: "d187-act",
      }),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED", statusCode: 403 });

    // JobWorker: role-less user must be denied with FORBIDDEN (never escalated to admin)
    const rolelessUser = await users.createUser({
      email: "roleless@m28.test",
      displayName: "Roleless",
      password: "StrongPassword123!",
      roles: [],
      companyIds: [co.id],
      defaultCompanyId: co.id,
    });
    const bgScript = await scripts.createScript({
      appId: app.id,
      modelId: null,
      name: "bg_job_m28",
      label: "BG Job M28",
      trigger: "scheduled",
      sourceTs: `return { ran: true };`,
    });
    const job = await JobService.enqueueJob(db, {
      kind: "script",
      appId: app.id,
      scriptId: bgScript.id,
      companyId: co.id,
      actorId: rolelessUser.id,
      payload: {},
      maxAttempts: 1,
    });

    const worker = new JobWorker(db, cache);
    const processed = await worker.processNextJob("m28-worker");
    expect(processed?.id).toBe(job.id);
    expect(processed?.status).toBe("failed");
    expect(processed?.lastError).toContain("FORBIDDEN");
  });

  it("D188: ChatterService requires update permission for mutations, restricts delete to creator/assignee/admin, routes completeRecordActivity via dataDb & flushes logs", async () => {
    const companies = new CompanyService(db);
    const meta = new MetadataService(db);
    const cache = new ModelRuntimeCache();
    const scripts = new ScriptService(db);
    const users = new UserService(db, 1024);

    const co = await companies.createCompany({ name: "M28 Chat Co", code: "M28C" });
    const viewerUser = await users.createUser({
      email: "viewer@m28.test",
      displayName: "Viewer",
      password: "StrongPassword123!",
      roles: ["viewer_only"],
      companyIds: [co.id],
      defaultCompanyId: co.id,
    });
    const editorA = await users.createUser({
      email: "editorA@m28.test",
      displayName: "Editor A",
      password: "StrongPassword123!",
      roles: ["editor"],
      companyIds: [co.id],
      defaultCompanyId: co.id,
    });
    const editorB = await users.createUser({
      email: "editorB@m28.test",
      displayName: "Editor B",
      password: "StrongPassword123!",
      roles: ["editor"],
      companyIds: [co.id],
      defaultCompanyId: co.id,
    });

    const app = await meta.createApp({ apiName: "m28_chat_app", label: "M28 Chat App" });
    const lead = await meta.createModel(app.id, {
      apiName: "lead",
      label: "Lead",
      scope: "company",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true, unique: false }],
    });
    await db
      .insertInto("_sys_permissions")
      .values([
        {
          model_id: lead.id,
          role: "viewer_only",
          can_create: false,
          can_read: true,
          can_update: false,
          can_delete: false,
        },
        {
          model_id: lead.id,
          role: "editor",
          can_create: true,
          can_read: true,
          can_update: true,
          can_delete: false,
        },
      ])
      .execute();

    const doneScript = await scripts.createScript({
      appId: app.id,
      modelId: lead.id,
      name: "act_done_log",
      label: "Act Done Log",
      trigger: "action",
      sourceTs: `log.info("activity completed");`,
    });

    const chatter = new ChatterService({ db, cache, dataDb });
    const actType = await chatter.createActivityType(lead.id, {
      name: "follow_up",
      label: "Follow Up",
      scriptId: doneScript.id,
    });

    const records = new RecordService(db, cache, undefined, dataDb);
    const rec = await records.createRecord(
      "m28_chat_app",
      "lead",
      { name: "Lead 1" },
      editorA.id,
      undefined,
      co.id,
    );

    const viewerActor = { id: viewerUser.id, roles: ["viewer_only"] };
    const editorAActor = { id: editorA.id, roles: ["editor"] };
    const editorBActor = { id: editorB.id, roles: ["editor"] };

    // Viewer (read-only) is denied createChatterNote and createRecordActivity
    await expect(
      chatter.createChatterNote(
        "m28_chat_app",
        "lead",
        String(rec.id),
        { body: "Hi" },
        viewerActor,
        co.id,
      ),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });

    await expect(
      chatter.createRecordActivity(
        "m28_chat_app",
        "lead",
        String(rec.id),
        { activityTypeId: actType.id, summary: "Call", dueDate: "2026-12-20" },
        viewerActor,
        co.id,
      ),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });

    // Editor A creates activity; Editor B cannot delete it (not creator/assignee/admin)
    const createdAct = await chatter.createRecordActivity(
      "m28_chat_app",
      "lead",
      String(rec.id),
      { activityTypeId: actType.id, summary: "Call", dueDate: "2026-12-20" },
      editorAActor,
      co.id,
    );
    await expect(
      chatter.deleteRecordActivity(
        "m28_chat_app",
        "lead",
        String(rec.id),
        createdAct.id,
        editorBActor,
        co.id,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });

    // Completing activity flushes budget.logs to _sys_script_logs
    const doneAct = await chatter.completeRecordActivity(
      "m28_chat_app",
      "lead",
      String(rec.id),
      createdAct.id,
      { feedback: "Done!" },
      editorAActor,
      co.id,
      "d188-corr",
    );
    expect(doneAct.status).toBe("done");

    const scriptLogs = await db
      .selectFrom("_sys_script_logs")
      .select(["correlation_id", "status"])
      .where("correlation_id", "=", "d188-corr")
      .execute();
    expect(scriptLogs.length).toBe(1);
    expect(scriptLogs[0]?.status).toBe("ok");
  });
});
