import { type AppIconConfig, MAX_APP_ICON_BYTES, type SmappPackage } from "@erp/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { planAppPackage } from "../src/packages/planner.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const DEV_TOKEN = "m14-dev-token";

// Minimal valid magic-byte payloads
const VALID_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]).toString("base64");

const VALID_JPEG_BASE64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]).toString("base64");

const VALID_WEBP_BASE64 = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]).toString("base64");

describe("M14 App Icons, Magic-Byte Validation, Catalog & Packaging (B45–B48)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let companyId: string;

  const headers = (): { Authorization: string; "x-company-id": string } => ({
    Authorization: `Bearer ${DEV_TOKEN}`,
    "x-company-id": companyId,
  });

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    const companies = new CompanyService(db);
    const comp = await companies.createCompany({ code: "M14", name: "M14 Test Company" });
    companyId = comp.id;

    app = await buildApp({
      db,
      devApiToken: DEV_TOKEN,
      logLevel: "silent",
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await container.stop();
  });

  it("B45: POST /meta/apps and PATCH /meta/apps/:id persist preset & uploaded iconConfig and expose it in GET /meta/overview", async () => {
    const presetConfig: AppIconConfig = {
      kind: "preset",
      icon: "Briefcase",
      color: "#fef08a",
      bgColor: "#1e293b",
    };

    const createRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: headers(),
      payload: {
        apiName: "m14_preset_app",
        label: "M14 Preset App",
        iconConfig: presetConfig,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json<{ id: string; iconConfig: AppIconConfig | null }>();
    expect(created.iconConfig).toEqual(presetConfig);

    const overview1 = await app.inject({
      method: "GET",
      url: "/meta/overview",
      headers: headers(),
    });
    expect(overview1.statusCode).toBe(200);
    const overviewApp1 = overview1
      .json<{ apps: Array<{ id: string; iconConfig?: AppIconConfig | null }> }>()
      .apps.find((a) => a.id === created.id);
    expect(overviewApp1?.iconConfig).toEqual(presetConfig);

    const uploadConfig: AppIconConfig = {
      kind: "upload",
      mimeType: "image/png",
      dataBase64: VALID_PNG_BASE64,
      bgColor: "#0f172a",
    };

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/apps/${created.id}`,
      headers: headers(),
      payload: {
        label: "M14 Updated App",
        iconConfig: uploadConfig,
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = patchRes.json<{ label: string; iconConfig: AppIconConfig | null }>();
    expect(updated.label).toBe("M14 Updated App");
    expect(updated.iconConfig).toEqual(uploadConfig);

    const overview2 = await app.inject({
      method: "GET",
      url: "/meta/overview",
      headers: headers(),
    });
    const overviewApp2 = overview2
      .json<{ apps: Array<{ id: string; label: string; iconConfig?: AppIconConfig | null }> }>()
      .apps.find((a) => a.id === created.id);
    expect(overviewApp2?.label).toBe("M14 Updated App");
    expect(overviewApp2?.iconConfig).toEqual(uploadConfig);
  });

  it("B46: Magic-byte validation accepts valid PNG/WebP/JPEG (<= 256 KB) and rejects SVG or mismatched bytes (400 INVALID_INPUT)", async () => {
    const validCases: Array<{
      mimeType: "image/png" | "image/webp" | "image/jpeg";
      dataBase64: string;
      apiName: string;
    }> = [
      { mimeType: "image/png", dataBase64: VALID_PNG_BASE64, apiName: "m14_png_ok" },
      { mimeType: "image/webp", dataBase64: VALID_WEBP_BASE64, apiName: "m14_webp_ok" },
      { mimeType: "image/jpeg", dataBase64: VALID_JPEG_BASE64, apiName: "m14_jpeg_ok" },
    ];

    for (const c of validCases) {
      const res = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: headers(),
        payload: {
          apiName: c.apiName,
          label: c.apiName,
          iconConfig: { kind: "upload", mimeType: c.mimeType, dataBase64: c.dataBase64 },
        },
      });
      expect(res.statusCode).toBe(201);
    }

    // Reject SVG disguised as PNG
    const svgBase64 = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    ).toString("base64");
    const svgRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: headers(),
      payload: {
        apiName: "m14_svg_bad",
        label: "Bad SVG",
        iconConfig: { kind: "upload", mimeType: "image/png", dataBase64: svgBase64 },
      },
    });
    expect(svgRes.statusCode).toBe(400);
    expect(svgRes.json<{ error: { code: string } }>().error.code).toBe("INVALID_INPUT");

    // Reject mismatched magic bytes (JPEG bytes declared as PNG)
    const mismatchRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: headers(),
      payload: {
        apiName: "m14_mismatch_bad",
        label: "Mismatch",
        iconConfig: { kind: "upload", mimeType: "image/png", dataBase64: VALID_JPEG_BASE64 },
      },
    });
    expect(mismatchRes.statusCode).toBe(400);
    expect(mismatchRes.json<{ error: { code: string } }>().error.code).toBe("INVALID_INPUT");

    // Reject oversized (> 256 KB decoded)
    const oversized = Buffer.alloc(MAX_APP_ICON_BYTES + 16, 0);
    oversized[0] = 0x89;
    oversized[1] = 0x50;
    oversized[2] = 0x4e;
    oversized[3] = 0x47;
    oversized[4] = 0x0d;
    oversized[5] = 0x0a;
    oversized[6] = 0x1a;
    oversized[7] = 0x0a;
    const oversizedRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: headers(),
      payload: {
        apiName: "m14_huge_bad",
        label: "Too Big",
        iconConfig: {
          kind: "upload",
          mimeType: "image/png",
          dataBase64: oversized.toString("base64"),
        },
      },
    });
    expect(oversizedRes.statusCode).toBe(400);
    expect(oversizedRes.json<{ error: { code: string } }>().error.code).toBe("INVALID_INPUT");
  });

  it("B47: GET /catalog exposes iconConfig on apps", async () => {
    const iconConfig: AppIconConfig = {
      kind: "preset",
      icon: "Truck",
      color: "#ffffff",
      bgColor: "#047857",
    };

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: headers(),
      payload: {
        apiName: "m14_fleet",
        label: "M14 Fleet",
        iconConfig,
      },
    });
    expect(appRes.statusCode).toBe(201);
    const appId = appRes.json<{ id: string }>().id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: headers(),
      payload: {
        apiName: "vehicle",
        label: "Vehicle",
        scope: "company",
        fields: [{ apiName: "plate", label: "Plate", type: "text", required: true }],
      },
    });
    expect(modelRes.statusCode).toBe(201);

    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: headers(),
    });
    expect(catRes.statusCode).toBe(200);
    const fleet = catRes
      .json<{ apps: Array<{ apiName: string; iconConfig?: AppIconConfig | null }> }>()
      .apps.find((a) => a.apiName === "m14_fleet");
    expect(fleet?.iconConfig).toEqual(iconConfig);
  });

  it("B48: .smapp export/plan/apply/upgrade preserves iconConfig (both preset and uploaded)", async () => {
    const presetIcon: AppIconConfig = {
      kind: "preset",
      icon: "Globe",
      color: "#ffffff",
      bgColor: "#1d4ed8",
    };
    const uploadIcon: AppIconConfig = {
      kind: "upload",
      mimeType: "image/webp",
      dataBase64: VALID_WEBP_BASE64,
    };

    const createRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: headers(),
      payload: {
        apiName: "m14_pkg_src",
        label: "M14 Pkg Source",
        iconConfig: presetIcon,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const srcAppId = createRes.json<{ id: string }>().id;

    await app.inject({
      method: "POST",
      url: `/meta/apps/${srcAppId}/models`,
      headers: headers(),
      payload: {
        apiName: "item",
        label: "Item",
        scope: "company",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });

    const exported = await exportAppPackage(db, srcAppId, { version: "1.0.0" });
    expect(exported.package.manifest.iconConfig).toEqual(presetIcon);

    // Install into a new apiName
    const installPkg: SmappPackage = {
      ...exported.package,
      manifest: {
        ...exported.package.manifest,
        apiName: "m14_pkg_dst",
        label: "M14 Pkg Dest",
      },
    };
    const installPlan = await planAppPackage(db, { package: installPkg });
    expect(installPlan.mode).toBe("install");
    const installResult = await applyAppPackage(
      db,
      { package: installPkg, planHash: installPlan.planHash },
      null,
    );
    expect(installResult.plan.mode).toBe("install");

    const overviewAfterInstall = await app.inject({
      method: "GET",
      url: "/meta/overview",
      headers: headers(),
    });
    const installedApp = overviewAfterInstall
      .json<{ apps: Array<{ apiName: string; iconConfig?: AppIconConfig | null }> }>()
      .apps.find((a) => a.apiName === "m14_pkg_dst");
    expect(installedApp?.iconConfig).toEqual(presetIcon);

    // Upgrade to uploaded icon
    const upgradePkg: SmappPackage = {
      ...installPkg,
      manifest: {
        ...installPkg.manifest,
        version: "1.1.0",
        iconConfig: uploadIcon,
      },
    };
    const upgradePlan = await planAppPackage(db, { package: upgradePkg });
    expect(upgradePlan.mode).toBe("upgrade");
    await applyAppPackage(db, { package: upgradePkg, planHash: upgradePlan.planHash }, null);

    const overviewAfterUpgrade = await app.inject({
      method: "GET",
      url: "/meta/overview",
      headers: headers(),
    });
    const upgradedApp = overviewAfterUpgrade
      .json<{ apps: Array<{ apiName: string; iconConfig?: AppIconConfig | null }> }>()
      .apps.find((a) => a.apiName === "m14_pkg_dst");
    expect(upgradedApp?.iconConfig).toEqual(uploadIcon);
  });
});
