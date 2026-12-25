import type { SmappPackage } from "@erp/shared";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { LocalDiskStorage } from "../src/attachments/storage.js";
import { loadConfig } from "../src/config.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DEV_HEADERS = {
  authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "content-type": "application/json",
};

// Minimal valid 1x1 PNG (magic bytes 89 50 4E 47 0D 0A 1A 0A)
const VALID_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const VALID_PDF = Buffer.from("%PDF-1.4\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");

function buildMultipart(
  filename: string,
  mimeType: string,
  content: Buffer,
): { body: Buffer; contentType: string } {
  const boundary = "----M34TestBoundary";
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
    "utf8",
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return {
    body: Buffer.concat([head, content, tail]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe("M34 Smart Stat Buttons, Image & File Fields & Modern Widgets (D211–D216)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let storageDir: string;
  let mainCompanyId: string;
  let secondCompanyId: string;
  let appId: string;
  let customerModelId: string;
  let orderModelId: string;
  let adminCookie: string;
  let viewerCookie: string;
  let customerId: string;
  let uploadedPngId: string;
  let uploadedPdfId: string;

  const login = async (email: string, password: string): Promise<string> => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email, password },
    });
    expect(res.statusCode).toBe(200);
    const setCookie = res.headers["set-cookie"];
    const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    return first?.split(";")[0] ?? "";
  };

  beforeAll(async () => {
    storageDir = mkdtempSync(join(tmpdir(), "sm-m34-"));
    container = await createTestDatabase();
    const uri = container.getConnectionUri();
    db = createDb(uri);
    await runMigrations(db);

    const config = loadConfig({
      DATABASE_URL: uri,
      NODE_ENV: "test",
      DEV_BEARER_TOKEN: TEST_DEV_TOKEN,
    });
    app = await buildApp({
      db,
      databaseUrl: uri,
      version: config.APP_VERSION,
      appOrigin: "http://localhost:5173",
      enableDevAuth: true,
      devApiToken: TEST_DEV_TOKEN,
      scryptN: 1024,
      attachmentStorage: new LocalDiskStorage(storageDir),
    });
    await app.ready();

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: DEV_HEADERS,
    });
    const companies = (companiesRes.json() as { data: Array<{ id: string; code: string }> }).data;
    mainCompanyId = companies.find((c) => c.code === "MAIN")?.id ?? "";

    const secondCoRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: DEV_HEADERS,
      payload: { code: "BETA", name: "Beta Corp" },
    });
    expect(secondCoRes.statusCode).toBe(201);
    secondCompanyId = (secondCoRes.json() as { data: { id: string } }).data.id;

    // Create admin & viewer users
    const createUser = async (email: string, roles: string[], companyIds: string[]) => {
      const uRes = await app.inject({
        method: "POST",
        url: "/admin/users",
        headers: DEV_HEADERS,
        payload: { email, displayName: email, password: "m34-password-123", roles },
      });
      expect(uRes.statusCode).toBe(201);
      const userId = (uRes.json() as { data: { id: string } }).data.id;
      const mRes = await app.inject({
        method: "PUT",
        url: `/admin/users/${userId}/companies`,
        headers: DEV_HEADERS,
        payload: { companyIds },
      });
      expect(mRes.statusCode).toBe(200);
      return userId;
    };

    await createUser("m34-admin@example.com", ["admin", "user"], [mainCompanyId, secondCompanyId]);
    await createUser("m34-viewer@example.com", ["viewer"], [mainCompanyId]);
    adminCookie = await login("m34-admin@example.com", "m34-password-123");
    viewerCookie = await login("m34-viewer@example.com", "m34-password-123");
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
    if (storageDir) {
      rmSync(storageDir, { recursive: true, force: true });
    }
  });

  it("D211: image & file fields create uuid columns and modern widget configs validate", async () => {
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: DEV_HEADERS,
      payload: { apiName: "m34_crm", label: "M34 CRM" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const custRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: DEV_HEADERS,
      payload: {
        apiName: "customer",
        label: "Customers",
        scope: "company",
        fields: [
          { apiName: "name", label: "Name", type: "text", required: true },
          {
            apiName: "avatar",
            label: "Avatar",
            type: "image",
            config: { shape: "circle", maxSizeBytes: 2 * 1024 * 1024 },
          },
          {
            apiName: "contract",
            label: "Contract",
            type: "file",
            writableRoles: ["admin"],
            readableRoles: ["admin"],
          },
          {
            apiName: "completion",
            label: "Completion",
            type: "number",
            config: { widget: "percentage" },
          },
          {
            apiName: "rating",
            label: "Rating",
            type: "number",
            config: { widget: "rating" },
          },
          {
            apiName: "credit_limit",
            label: "Credit Limit",
            type: "decimal",
            config: { precision: 14, scale: 2, widget: "currency", currencyCode: "EUR" },
          },
          {
            apiName: "tier",
            label: "Tier",
            type: "select",
            config: {
              widget: "badge",
              options: [
                { value: "gold", label: "Gold", color: "warning" },
                { value: "vip", label: "VIP", color: "success" },
              ],
            },
          },
        ],
      },
    });
    expect(custRes.statusCode).toBe(201);
    const custBody = custRes.json() as {
      id: string;
      physicalSchema: string;
      physicalTable: string;
      fields: Array<{ apiName: string; physicalColumn: string; type: string }>;
    };
    customerModelId = custBody.id;

    const avatarField = custBody.fields.find((f) => f.apiName === "avatar");
    expect(avatarField?.type).toBe("image");

    const colCheck = await sql<{ data_type: string }>`
      SELECT data_type
      FROM information_schema.columns
      WHERE table_schema = ${custBody.physicalSchema}
        AND table_name = ${custBody.physicalTable}
        AND column_name = ${avatarField?.physicalColumn ?? ""}
    `.execute(db);
    expect(colCheck.rows[0]?.data_type).toBe("uuid");
  });

  it("D212: field-upload stages pre-save image & file uploads and rejects bad MIME / magic bytes", async () => {
    // Reject non-image MIME on image field
    const badMime = buildMultipart("fake.pdf", "application/pdf", VALID_PDF);
    const badMimeRes = await app.inject({
      method: "POST",
      url: "/data/m34_crm/customer/field-upload/avatar",
      headers: {
        cookie: adminCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
        "content-type": badMime.contentType,
      },
      payload: badMime.body,
    });
    expect(badMimeRes.statusCode).toBe(400);

    // Reject spoofed magic bytes
    const spoof = buildMultipart("evil.png", "image/png", Buffer.from("<html>xss</html>"));
    const spoofRes = await app.inject({
      method: "POST",
      url: "/data/m34_crm/customer/field-upload/avatar",
      headers: {
        cookie: adminCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
        "content-type": spoof.contentType,
      },
      payload: spoof.body,
    });
    expect(spoofRes.statusCode).toBe(400);

    // Accept valid PNG
    const goodPng = buildMultipart("avatar.png", "image/png", VALID_PNG);
    const pngRes = await app.inject({
      method: "POST",
      url: "/data/m34_crm/customer/field-upload/avatar",
      headers: {
        cookie: adminCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
        "content-type": goodPng.contentType,
      },
      payload: goodPng.body,
    });
    expect(pngRes.statusCode).toBe(201);
    const pngDto = pngRes.json() as { id: string; recordId: string | null; fieldApiName: string };
    expect(pngDto.recordId).toBeNull();
    expect(pngDto.fieldApiName).toBe("avatar");
    uploadedPngId = pngDto.id;

    // Accept valid PDF
    const goodPdf = buildMultipart("contract.pdf", "application/pdf", VALID_PDF);
    const pdfRes = await app.inject({
      method: "POST",
      url: "/data/m34_crm/customer/field-upload/contract",
      headers: {
        cookie: adminCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
        "content-type": goodPdf.contentType,
      },
      payload: goodPdf.body,
    });
    expect(pdfRes.statusCode).toBe(201);
    uploadedPdfId = (pdfRes.json() as { id: string }).id;
  });

  it("D213: field-file serves PNG inline with nosniff and forces attachment for PDF", async () => {
    const imgRes = await app.inject({
      method: "GET",
      url: `/data/m34_crm/customer/field-file/${uploadedPngId}?inline=1`,
      headers: {
        cookie: adminCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(imgRes.statusCode).toBe(200);
    expect(imgRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(imgRes.headers["content-disposition"])).toMatch(/^inline;/);

    const pdfRes = await app.inject({
      method: "GET",
      url: `/data/m34_crm/customer/field-file/${uploadedPdfId}?inline=1`,
      headers: {
        cookie: adminCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(pdfRes.headers["content-disposition"])).toMatch(/^attachment;/);
  });

  it("D214: field-level ACL and company scope protect field-file downloads", async () => {
    // Grant viewer read/update on customer model
    const permRes = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: DEV_HEADERS,
      payload: {
        role: "viewer",
        modelId: customerModelId,
        canRead: true,
        canCreate: false,
        canUpdate: true,
        canDelete: false,
      },
    });
    expect(permRes.statusCode).toBe(200);

    // Viewer can read avatar (no readableRoles restriction)
    const okRes = await app.inject({
      method: "GET",
      url: `/data/m34_crm/customer/field-file/${uploadedPngId}?inline=1`,
      headers: {
        cookie: viewerCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(okRes.statusCode).toBe(200);

    // Viewer CANNOT read contract (readableRoles: ["admin"])
    const deniedRes = await app.inject({
      method: "GET",
      url: `/data/m34_crm/customer/field-file/${uploadedPdfId}`,
      headers: {
        cookie: viewerCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(deniedRes.statusCode).toBe(403);

    // Cross-company access returns 404
    const wrongCoRes = await app.inject({
      method: "GET",
      url: `/data/m34_crm/customer/field-file/${uploadedPngId}`,
      headers: {
        cookie: adminCookie,
        origin: "http://localhost:5173",
        "x-company-id": secondCompanyId,
      },
    });
    expect(wrongCoRes.statusCode).toBe(404);
  });

  it("D215: smart stat buttons auto-discover inverse relations, respect ACL/overrides & return scoped counts", async () => {
    // Create Order model with many_to_one -> customer
    const orderRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: DEV_HEADERS,
      payload: {
        apiName: "order",
        label: "Orders",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "customer",
            label: "Customer",
            type: "many_to_one",
            config: { targetModelId: customerModelId, onDelete: "cascade" },
          },
        ],
      },
    });
    expect(orderRes.statusCode).toBe(201);
    orderModelId = (orderRes.json() as { id: string }).id;

    // Create customer record using staged media
    const custCreateRes = await app.inject({
      method: "POST",
      url: "/data/m34_crm/customer",
      headers: {
        cookie: adminCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
      payload: {
        name: "Acme Solar",
        avatar: uploadedPngId,
        contract: uploadedPdfId,
        completion: 75,
        rating: 4,
        credit_limit: "15000.00",
        tier: "vip",
      },
    });
    expect(custCreateRes.statusCode).toBe(201);
    customerId = (custCreateRes.json() as { data: { id: string } }).data.id;

    // Create 2 orders in MAIN for this customer
    for (const title of ["Order 1", "Order 2"]) {
      const oRes = await app.inject({
        method: "POST",
        url: "/data/m34_crm/order",
        headers: {
          cookie: adminCookie,
          origin: "http://localhost:5173",
          "x-company-id": mainCompanyId,
        },
        payload: { title, customer: customerId },
      });
      expect(oRes.statusCode).toBe(201);
    }

    // Catalog for admin includes statButton for orders; viewer (no read on order) does NOT
    const adminCat = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { cookie: adminCookie },
    });
    const adminCustModel = (
      adminCat.json() as {
        apps: Array<{
          apiName: string;
          models: Array<{
            apiName: string;
            statButtons?: Array<{ model: string; count?: number }>;
          }>;
        }>;
      }
    ).apps
      .find((a) => a.apiName === "m34_crm")
      ?.models.find((m) => m.apiName === "customer");
    expect(adminCustModel?.statButtons?.some((b) => b.model === "order")).toBe(true);

    const viewerCat = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { cookie: viewerCookie },
    });
    const viewerCustModel = (
      viewerCat.json() as {
        apps: Array<{
          apiName: string;
          models: Array<{ apiName: string; statButtons?: Array<{ model: string }> }>;
        }>;
      }
    ).apps
      .find((a) => a.apiName === "m34_crm")
      ?.models.find((m) => m.apiName === "customer");
    expect(viewerCustModel?.statButtons ?? []).toHaveLength(0);

    // Stats endpoint returns count = 2 for admin
    const statsRes = await app.inject({
      method: "GET",
      url: `/data/m34_crm/customer/${customerId}/stats`,
      headers: {
        cookie: adminCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(statsRes.statusCode).toBe(200);
    const statsBody = statsRes.json() as {
      stats: Array<{ model: string; filterField: string; count: number; label: string }>;
    };
    expect(statsBody.stats).toHaveLength(1);
    expect(statsBody.stats[0]?.count).toBe(2);
    expect(statsBody.stats[0]?.filterField).toBe("customer");

    // Apply statButtons override (rename label) and confirm override flows through
    const modelDetail = await app.inject({
      method: "GET",
      url: `/meta/models/${customerModelId}`,
      headers: DEV_HEADERS,
    });
    const rev = (modelDetail.json() as { revision: number }).revision;
    const settingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${customerModelId}/settings`,
      headers: DEV_HEADERS,
      payload: {
        baseRevision: rev,
        statButtons: [
          {
            appApiName: "m34_crm",
            modelApiName: "order",
            filterFieldApiName: "customer",
            label: "Sales Orders",
            icon: "package",
          },
        ],
      },
    });
    expect(settingsRes.statusCode).toBe(200);

    const statsAfter = await app.inject({
      method: "GET",
      url: `/data/m34_crm/customer/${customerId}/stats`,
      headers: {
        cookie: adminCookie,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    const afterBody = statsAfter.json() as {
      stats: Array<{ label: string; icon?: string; count: number }>;
    };
    expect(afterBody.stats[0]?.label).toBe("Sales Orders");
    expect(afterBody.stats[0]?.icon).toBe("package");
    expect(orderModelId).toBeTruthy();
  });

  it("D216: .smapp export/apply round-trip preserves image/file, widgets, colors & statButtons", async () => {
    const exported = await exportAppPackage(db, appId, { version: "1.0.0" });
    const pkg: SmappPackage = exported.package;
    const custModel = pkg.models.find((m) => m.apiName === "customer");
    expect(custModel).toBeDefined();
    expect(custModel?.fields.find((f) => f.apiName === "avatar")?.type).toBe("image");
    expect(custModel?.fields.find((f) => f.apiName === "contract")?.type).toBe("file");
    expect(custModel?.fields.find((f) => f.apiName === "credit_limit")?.config.currencyCode).toBe(
      "EUR",
    );
    expect(custModel?.settings?.statButtons?.[0]?.label).toBe("Sales Orders");

    const reapplied = await applyAppPackage(
      db,
      { package: pkg, confirmWarnings: true, allowDowngrade: false },
      { actorId: "admin" },
    );
    expect(reapplied.install.packageVersion).toBe("1.0.0");
  });
});
