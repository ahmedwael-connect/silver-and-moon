import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  canonicalizeSmappJson,
  PackageApplyResponseSchema,
  PackagePlanResponseSchema,
  SmappLicensePayloadSchema,
  SMAPP_LICENSE_FORMAT_VERSION,
  SmappPackageSchema,
  type SmappPackage,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { JobWorker } from "../src/jobs/worker.js";
import {
  generateEd25519Keypair,
  signLicenseToken,
  signSmappPackage,
} from "../src/packages/crypto.js";
import { SEALED_SOURCE_PLACEHOLDER } from "../src/packages/locks.js";
import { compileScriptSource } from "../src/scripting/compiler.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-course-admin-01";
const USER_TOKEN = "test-only-dev-api-token-course-user-02";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const CAPSTONE_SMAPP_PATH = path.join(
  REPO_ROOT,
  "docs",
  "course",
  "solutions",
  "service_desk-1.0.0.smapp",
);

describe("Silver & Moon Developer Course — Service Desk Capstone", () => {
  let pg: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let companyId: string;
  let userCookie: string;

  let assetId: string;
  let techId: string;
  let ticketId: string;
  let ticketNumber: string;
  let ticketUpdatedAt: string;

  beforeAll(async () => {
    pg = await createTestDatabase();
    db = createDb(pg.connectionUri);
    app = await buildApp({
      db,
      logger: false,
      appOrigin: "http://localhost:5173",
      enableDevAuth: true,
      devUsers: [
        { token: ADMIN_TOKEN, id: "dev-admin-course", roles: ["admin"] },
        { token: USER_TOKEN, id: "dev-user-course", roles: ["user"] },
      ],
    });
    await app.ready();

    const compRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "APEX", name: "Apex Field Services" },
    });
    expect(compRes.statusCode).toBe(201);
    companyId = (compRes.json() as { data: { id: string } }).data.id;

    const userRes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        email: "course-tech@example.com",
        displayName: "Course Dispatcher",
        password: "Password123!",
        roles: ["user", "admin"],
      },
    });
    expect(userRes.statusCode).toBe(201);
    const createdUserId = (userRes.json() as { data: { id: string } }).data.id;

    const memberRes = await app.inject({
      method: "PUT",
      url: `/admin/users/${createdUserId}/companies`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { companyIds: [companyId] },
    });
    expect(memberRes.statusCode).toBe(200);

    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "course-tech@example.com", password: "Password123!" },
    });
    expect(loginRes.statusCode).toBe(200);
    const setCookies = loginRes.headers["set-cookie"];
    const cookieList = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
    userCookie = cookieList.map((c) => c.split(";")[0]).join("; ");
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await pg.stop();
  });

  it("canonicalizes and installs service_desk-1.0.0.smapp cleanly", async () => {
    const raw = fs.readFileSync(CAPSTONE_SMAPP_PATH, "utf8");
    const parsedJson = JSON.parse(raw) as unknown;
    const pkg = SmappPackageSchema.parse(parsedJson);
    expect(canonicalizeSmappJson(pkg)).toBe(raw.trimEnd());

    const planRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { package: pkg },
    });
    expect(planRes.statusCode).toBe(200);
    const plan = PackagePlanResponseSchema.parse(planRes.json());
    expect(plan.blockers).toEqual([]);
    expect(plan.mode).toBe("install");

    const applyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { package: pkg, applyPermissions: true },
    });
    expect(applyRes.statusCode).toBe(200);
    const applied = PackageApplyResponseSchema.parse(applyRes.json());
    expect(applied.install.appApiName).toBe("service_desk");
    expect(applied.install.packageVersion).toBe("1.0.0");
  });

  it("creates customer_asset, technician, and service_ticket with TKT-{YYYY}-0001 and 14% VAT Decimal math", async () => {
    const assetRes = await app.inject({
      method: "POST",
      url: "/data/service_desk/customer_asset",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        serial_number: "SN-CHILLER-900",
        model_name: "Industrial Chiller X900",
        customer_name: "Delta Foods Ltd",
        customer_email: "ops@deltafoods.example.com",
        warranty_expiry: "2027-06-30",
        active: true,
      },
    });
    expect(assetRes.statusCode).toBe(201);
    assetId = (assetRes.json() as { data: { id: string } }).data.id;

    const techRes = await app.inject({
      method: "POST",
      url: "/data/service_desk/technician",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        employee_code: "TECH-007",
        full_name: "Tariq Mansour",
        specialty: "mechanical",
        hourly_rate: "200.00",
        available: true,
      },
    });
    expect(techRes.statusCode).toBe(201);
    techId = (techRes.json() as { data: { id: string } }).data.id;

    // 2.5h * 200.00 + 100.00 parts = 600.00 subtotal -> 14% VAT = 84.00 -> total = 684.00
    const ticketRes = await app.inject({
      method: "POST",
      url: "/data/service_desk/service_ticket",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        title: "Compressor vibration check",
        description: "Abnormal noise on startup",
        asset_id: assetId,
        technician_id: techId,
        priority: "high",
        due_date: "2020-01-15",
        labor_hours: "2.50",
        parts_cost: "100.00",
      },
    });
    expect(ticketRes.statusCode).toBe(201);
    const created = (ticketRes.json() as { data: Record<string, unknown> }).data;
    ticketId = String(created.id);
    ticketNumber = String(created.ticket_number);
    ticketUpdatedAt = String(created.updatedAt);

    const year = new Date().getUTCFullYear();
    expect(ticketNumber).toBe(`TKT-${year}-0001`);
    expect(created.status).toBe("new");
    expect(created.hourly_rate).toBe("200.00");
    expect(created.subtotal).toBe("600.00");
    expect(created.vat_amount).toBe("84.00");
    expect(created.total_amount).toBe("684.00");
  });

  it("computes live VAT/total on field_change and rejects declarative validation discount_pct > 50", async () => {
    const fcRes = await app.inject({
      method: "POST",
      url: "/data/service_desk/service_ticket/field-change",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        field: "labor_hours",
        recordId: ticketId,
        values: {
          technician_id: techId,
          labor_hours: "3.00",
          hourly_rate: "200.00",
          parts_cost: "100.00",
          discount_pct: "10.00",
        },
      },
    });
    expect(fcRes.statusCode).toBe(200);
    const fcBody = fcRes.json() as {
      values: Record<string, unknown>;
      uiEffects: Array<{ type: string; field?: string }>;
    };
    // (3 * 200 + 100) * 0.9 = 630.00; VAT = 88.20; total = 718.20
    expect(fcBody.values.subtotal).toBe("630.00");
    expect(fcBody.values.vat_amount).toBe("88.20");
    expect(fcBody.values.total_amount).toBe("718.20");
    expect(
      fcBody.uiEffects.some((e) => e.type === "highlightField" && e.field === "total_amount"),
    ).toBe(true);

    const invalidDiscRes = await app.inject({
      method: "PATCH",
      url: `/data/service_desk/service_ticket/${ticketId}`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": `"${ticketUpdatedAt}"`,
      },
      payload: { discount_pct: "60.00" },
    });
    expect(invalidDiscRes.statusCode).toBe(400);
  });

  it("executes dispatch_wizard, discount_wizard, workflow transitions, locked state guard, and duplicate_ticket", async () => {
    // 1. Dispatch wizard assigns technician & updates due_date
    const dispatchRes = await app.inject({
      method: "POST",
      url: "/data/service_desk/wizards/dispatch_wizard/submit",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        model: "service_ticket",
        recordId: ticketId,
        values: {
          technician_id: techId,
          due_date: "2020-01-10",
        },
      },
    });
    expect(dispatchRes.statusCode).toBe(200);
    const dispatchBody = dispatchRes.json() as {
      result: { ticket: Record<string, unknown> };
      uiEffects: Array<{ type: string }>;
    };
    expect(dispatchBody.result.ticket.technician_id).toBe(techId);
    expect(dispatchBody.uiEffects.some((e) => e.type === "toast")).toBe(true);
    ticketUpdatedAt = String(dispatchBody.result.ticket.updatedAt ?? ticketUpdatedAt);

    // 2. Discount wizard applies 10% discount -> subtotal 540.00, VAT 75.60, total 615.60
    const discountRes = await app.inject({
      method: "POST",
      url: "/data/service_desk/wizards/discount_wizard/submit",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        model: "service_ticket",
        recordId: ticketId,
        values: {
          discount_pct: "10.00",
          reason: "VIP maintenance contract",
        },
      },
    });
    expect(discountRes.statusCode).toBe(200);
    const discountBody = discountRes.json() as { result: { ticket: Record<string, unknown> } };
    expect(discountBody.result.ticket.subtotal).toBe("540.00");
    expect(discountBody.result.ticket.vat_amount).toBe("75.60");
    expect(discountBody.result.ticket.total_amount).toBe("615.60");
    ticketUpdatedAt = String(discountBody.result.ticket.updatedAt ?? ticketUpdatedAt);

    // 3. Workflow: new -> assigned -> in_progress
    const assignRes = await app.inject({
      method: "POST",
      url: `/data/service_desk/service_ticket/${ticketId}/transitions/assign`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
      },
      payload: {},
    });
    expect(assignRes.statusCode).toBe(200);
    const assigned = (assignRes.json() as { record: Record<string, unknown> }).record;
    expect(assigned.status).toBe("assigned");
    ticketUpdatedAt = String(assigned.updatedAt);

    const startRes = await app.inject({
      method: "POST",
      url: `/data/service_desk/service_ticket/${ticketId}/transitions/start_work`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
      },
      payload: {},
    });
    expect(startRes.statusCode).toBe(200);
    const started = (startRes.json() as { record: Record<string, unknown> }).record;
    expect(started.status).toBe("in_progress");
    ticketUpdatedAt = String(started.updatedAt);

    // Guard check: resolve without resolution_notes must fail
    const resolveFailRes = await app.inject({
      method: "POST",
      url: `/data/service_desk/service_ticket/${ticketId}/transitions/resolve`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
      },
      payload: {},
    });
    expect(resolveFailRes.statusCode).toBe(409);

    // Add resolution notes, then resolve -> close
    const patchNotesRes = await app.inject({
      method: "PATCH",
      url: `/data/service_desk/service_ticket/${ticketId}`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": `"${ticketUpdatedAt}"`,
      },
      payload: { resolution_notes: "Replaced worn drive belt and balanced rotor." },
    });
    expect(patchNotesRes.statusCode).toBe(200);
    ticketUpdatedAt = String(
      (patchNotesRes.json() as { data: { updatedAt: string } }).data.updatedAt,
    );

    const resolveRes = await app.inject({
      method: "POST",
      url: `/data/service_desk/service_ticket/${ticketId}/transitions/resolve`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
      },
      payload: {},
    });
    expect(resolveRes.statusCode).toBe(200);
    ticketUpdatedAt = String(
      (resolveRes.json() as { record: { updatedAt: string } }).record.updatedAt,
    );

    const closeRes = await app.inject({
      method: "POST",
      url: `/data/service_desk/service_ticket/${ticketId}/transitions/close`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
      },
      payload: { confirmed: true },
    });
    expect(closeRes.statusCode).toBe(200);
    const closed = (closeRes.json() as { record: Record<string, unknown> }).record;
    expect(closed.status).toBe("closed");
    ticketUpdatedAt = String(closed.updatedAt);

    // Locked state protection: cannot edit a closed ticket
    const editLockedRes = await app.inject({
      method: "PATCH",
      url: `/data/service_desk/service_ticket/${ticketId}`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": `"${ticketUpdatedAt}"`,
      },
      payload: { title: "Should be blocked" },
    });
    expect(editLockedRes.statusCode).toBe(409);

    // 4. Duplicate ticket action creates TKT-{YYYY}-0002 in "new" status
    const dupRes = await app.inject({
      method: "POST",
      url: `/data/service_desk/service_ticket/${ticketId}/actions/duplicate_ticket`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {},
    });
    expect(dupRes.statusCode).toBe(200);
    const dupBody = dupRes.json() as { result: { ticketNumber: string } };
    const year = new Date().getUTCFullYear();
    expect(dupBody.result.ticketNumber).toBe(`TKT-${year}-0002`);
  });

  it("runs sla_overdue_check scheduled script and delivers admin notification", async () => {
    // Create an overdue open ticket in the current company
    const overdueRes = await app.inject({
      method: "POST",
      url: "/data/service_desk/service_ticket",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        title: "Overdue calibration",
        asset_id: assetId,
        priority: "urgent",
        due_date: "2020-01-01",
      },
    });
    expect(overdueRes.statusCode).toBe(201);

    const schedulesRes = await app.inject({
      method: "GET",
      url: "/meta/schedules",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(schedulesRes.statusCode).toBe(200);
    const schedules = (schedulesRes.json() as { data: Array<{ id: string; name: string }> }).data;
    const slaSchedule = schedules.find((s) => s.name === "sla_overdue_check");
    expect(slaSchedule).toBeDefined();
    if (!slaSchedule) {
      throw new Error("sla_overdue_check schedule not found");
    }

    const triggerRes = await app.inject({
      method: "POST",
      url: `/meta/schedules/${slaSchedule.id}/run`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyId },
    });
    expect(triggerRes.statusCode).toBe(201);

    const worker = new JobWorker(db);
    await worker.processNextJob();

    const notifRes = await app.inject({
      method: "GET",
      url: "/me/notifications",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    expect(notifRes.statusCode).toBe(200);
    const notifications = (notifRes.json() as { notifications: Array<{ title: string }> })
      .notifications;
    expect(notifications.some((n) => n.title === "Overdue Service Tickets")).toBe(true);
  });

  it("renders bilingual job_sheet_invoice HTML and executes service_desk_overview aggregate", async () => {
    const printRes = await app.inject({
      method: "GET",
      url: `/data/service_desk/service_ticket/${ticketId}/print/job_sheet_invoice?format=html&lang=ar`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    expect(printRes.statusCode).toBe(200);
    expect(printRes.headers["content-type"]).toContain("text/html");
    expect(printRes.body).toContain(ticketNumber);
    expect(printRes.body).toContain("615.60");
    expect(printRes.body).toContain("أمر عمل وفاتورة ضريبية");

    const aggRes = await app.inject({
      method: "POST",
      url: "/data/service_desk/service_ticket/aggregate",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        groupBy: [{ field: "status" }],
        metrics: [
          { alias: "count", fn: "count" },
          { alias: "revenue", fn: "sum", field: "total_amount" },
        ],
      },
    });
    expect(aggRes.statusCode).toBe(200);
    const aggBody = aggRes.json() as { rows: Array<{ status: string; count: number }> };
    expect(aggBody.rows.some((r) => r.status === "closed" && r.count === 1)).toBe(true);
  });

  it("supports Ed25519 signing, locked + sealed scripts, offline license, 403 APP_LOCKED, and additive customer field", async () => {
    const raw = fs.readFileSync(CAPSTONE_SMAPP_PATH, "utf8");
    const basePkg = SmappPackageSchema.parse(JSON.parse(raw)) as SmappPackage;

    // Rename to commercial_desk to test fresh locked+licensed install alongside service_desk
    const commercialBase: SmappPackage = {
      ...basePkg,
      manifest: {
        ...basePkg.manifest,
        apiName: "commercial_desk",
        label: "Commercial Service Desk",
      },
      models: basePkg.models.map((m) => ({
        ...m,
        fields: m.fields.map((f) =>
          f.relation
            ? {
                ...f,
                relation: {
                  ...f.relation,
                  targetAppApiName: "commercial_desk",
                },
              }
            : f,
        ),
      })),
      scripts: await Promise.all(
        basePkg.scripts.map(async (s) => ({
          name: s.name,
          label: s.label,
          trigger: s.trigger,
          modelApiName: s.modelApiName,
          watchFields: s.watchFields,
          sealed: true,
          compiledJs: await compileScriptSource(s.sourceTs ?? ""),
          enabled: s.enabled,
        })),
      ),
    };

    const keypair = generateEd25519Keypair();
    const prevTrustedEnv = process.env.PACKAGE_TRUSTED_PUBLIC_KEYS;
    process.env.PACKAGE_TRUSTED_PUBLIC_KEYS = JSON.stringify([
      {
        keyId: keypair.keyId,
        publisher: "Silver & Moon Commercial",
        publicKeyPem: keypair.publicKeyPem,
      },
    ]);
    try {
      const signedPkg = signSmappPackage(commercialBase, {
        keyId: keypair.keyId,
        publisher: "Silver & Moon Commercial",
        privateKeyPem: keypair.privateKeyPem,
        locked: true,
        requiresLicense: true,
      });

      const licensePayload = SmappLicensePayloadSchema.parse({
        formatVersion: SMAPP_LICENSE_FORMAT_VERSION,
        appApiName: "commercial_desk",
        licensee: "Apex Field Services",
        issuedAt: new Date().toISOString(),
      });
      const licenseToken = signLicenseToken(licensePayload, {
        keyId: keypair.keyId,
        privateKeyPem: keypair.privateKeyPem,
      });

      const planRes = await app.inject({
        method: "POST",
        url: "/meta/packages/plan",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          package: signedPkg,
          licenseToken,
        },
      });
      expect(planRes.statusCode).toBe(200);
      const plan = PackagePlanResponseSchema.parse(planRes.json());
      expect(plan.blockers).toEqual([]);
      expect(plan.signatureStatus).toBe("verified");
      expect(plan.licenseStatus).toBe("valid");

      const applyRes = await app.inject({
        method: "POST",
        url: "/meta/packages/apply",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          package: signedPkg,
          applyPermissions: true,
          licenseToken,
        },
      });
      expect(applyRes.statusCode).toBe(200);
    } finally {
      if (prevTrustedEnv === undefined) {
        delete process.env.PACKAGE_TRUSTED_PUBLIC_KEYS;
      } else {
        process.env.PACKAGE_TRUSTED_PUBLIC_KEYS = prevTrustedEnv;
      }
    }

    // 1. Sealed script source is redacted
    const overviewRes = await app.inject({
      method: "GET",
      url: "/meta/overview",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(overviewRes.statusCode).toBe(200);
    const commApp = (
      overviewRes.json() as {
        apps: Array<{
          id: string;
          apiName: string;
          models: Array<{ id: string; apiName: string }>;
        }>;
      }
    ).apps.find((a) => a.apiName === "commercial_desk");
    expect(commApp).toBeDefined();
    if (!commApp) {
      throw new Error("commercial_desk app not found");
    }

    const scriptsRes = await app.inject({
      method: "GET",
      url: `/meta/scripts?appId=${commApp.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(scriptsRes.statusCode).toBe(200);
    const scripts = (scriptsRes.json() as { data: Array<{ sourceTs: string }> }).data;
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts[0]?.sourceTs).toBe(SEALED_SOURCE_PLACEHOLDER);

    // 2. Locked app rejects exporting or renaming with 403 APP_LOCKED
    const ticketModel = commApp.models.find((m) => m.apiName === "service_ticket");
    if (!ticketModel) {
      throw new Error("service_ticket model not found");
    }
    const lockExportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${commApp.id}/export`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {},
    });
    expect(lockExportRes.statusCode).toBe(403);
    expect((lockExportRes.json() as { error: { code: string } }).error.code).toBe("APP_LOCKED");

    // 3. Additive customer field extension succeeds on locked app
    const modelDetailRes = await app.inject({
      method: "GET",
      url: `/meta/models/${ticketModel.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(modelDetailRes.statusCode).toBe(200);
    const modelDetail = modelDetailRes.json() as {
      apiName: string;
      label: string;
      revision: number;
      fields: Array<{
        id: string;
        apiName: string;
        label: string;
        type: string;
        required: boolean;
        unique: boolean;
        config: Record<string, unknown>;
        relation?: { targetModelId: string; onDelete: string };
      }>;
    };

    const desiredFields = [
      ...modelDetail.fields.map((f) => ({
        id: f.id,
        apiName: f.apiName,
        label: f.label,
        type: f.type,
        required: f.required,
        unique: f.unique,
        config: f.config,
        ...(f.relation
          ? {
              relation: {
                targetModelId: f.relation.targetModelId,
                onDelete: f.relation.onDelete,
              },
            }
          : {}),
      })),
      {
        clientKey: "custom_po_ref",
        apiName: "custom_po_ref",
        label: "Customer PO Ref",
        type: "text",
        required: false,
        unique: false,
        config: {},
      },
    ];

    const rebuildPlanRes = await app.inject({
      method: "POST",
      url: `/meta/models/${ticketModel.id}/plan`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: modelDetail.apiName,
        label: modelDetail.label,
        fields: desiredFields,
      },
    });
    expect(rebuildPlanRes.statusCode).toBe(200);
    const rebuildPlan = rebuildPlanRes.json() as { planHash: string };

    const rebuildApplyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${ticketModel.id}/apply`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        planHash: rebuildPlan.planHash,
        desiredSpec: {
          apiName: modelDetail.apiName,
          label: modelDetail.label,
          fields: desiredFields,
        },
        acknowledgedStepKeys: [],
      },
    });
    expect(rebuildApplyRes.statusCode).toBe(200);
  });
});
