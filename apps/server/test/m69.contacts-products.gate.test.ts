import {
  ActionExecuteResponseSchema,
  DryRunScriptResultSchema,
  SmappPackageSchema,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { getStarterAppPackage } from "../src/packages/starter-apps.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const APP_ORIGIN = "http://localhost:5173";

describe("M69 Starter Apps: Contacts & Products Foundations Gate (D350–D355)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;
  let productsAppId: string;

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m69@example.com",
      displayName: "Admin M69",
      password: "Password123!",
      roles: ["admin"],
    });

    app = await buildApp({
      db,
      appOrigin: APP_ORIGIN,
      enableDevAuth: false,
      scryptN: 1024,
      logLevel: "silent",
    });
    await app.ready();

    const adminLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "admin-m69@example.com", password: "Password123!" },
    });
    expect(adminLogin.statusCode, adminLogin.body).toBe(200);
    adminCookie = String(adminLogin.headers["set-cookie"]).split(";")[0] ?? "";

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
    });
    expect(companiesRes.statusCode, companiesRes.body).toBe(200);
    const companies = (companiesRes.json() as { data: Array<{ id: string }> }).data;
    companyId = companies[0]?.id ?? "";
    expect(companyId.length).toBeGreaterThan(0);

    const membershipRes = await app.inject({
      method: "PUT",
      url: `/admin/users/${admin.id}/companies`,
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        companyIds: [companyId],
        defaultCompanyId: companyId,
      },
    });
    expect(membershipRes.statusCode, membershipRes.body).toBe(200);
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await dbHandle.stop();
  });

  function dataHeaders(): Record<string, string> {
    return {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      "x-company-id": companyId,
    };
  }

  it("D350: contacts and products compile cleanly and install via applyAppPackage with valid C04 scoping and legacy model compatibility", async () => {
    const contactsPkg = SmappPackageSchema.parse(getStarterAppPackage("contacts"));
    const productsPkg = SmappPackageSchema.parse(getStarterAppPackage("products"));

    const contactsInstall = await applyAppPackage(db, {
      package: contactsPkg,
      applyPermissions: true,
    });
    expect(contactsInstall.install.appApiName).toBe("contacts");

    const productsInstall = await applyAppPackage(db, {
      package: productsPkg,
      applyPermissions: true,
    });
    expect(productsInstall.install.appApiName).toBe("products");
    productsAppId = productsInstall.install.appId;

    // Verify C04 scoping in _sys_models for contacts
    const contactsModels = await db
      .selectFrom("_sys_models")
      .select(["api_name", "scope"])
      .where("app_id", "=", contactsInstall.install.appId)
      .execute();
    const contactsScopeByApi = new Map(contactsModels.map((m) => [m.api_name, m.scope]));
    expect(contactsScopeByApi.get("contact_title")).toBe("shared");
    expect(contactsScopeByApi.get("partner_tag")).toBe("shared");
    expect(contactsScopeByApi.get("partner")).toBe("company");
    expect(contactsScopeByApi.get("partner_bank")).toBe("company");
    // Backward-compatible legacy models preserved
    expect(contactsScopeByApi.get("company_account")).toBe("company");
    expect(contactsScopeByApi.get("contact")).toBe("company");

    // Verify C04 scoping in _sys_models for products
    const productsModels = await db
      .selectFrom("_sys_models")
      .select(["api_name", "scope"])
      .where("app_id", "=", productsInstall.install.appId)
      .execute();
    const productsScopeByApi = new Map(productsModels.map((m) => [m.api_name, m.scope]));
    expect(productsScopeByApi.get("uom_category")).toBe("shared");
    expect(productsScopeByApi.get("uom")).toBe("shared");
    expect(productsScopeByApi.get("product_attribute")).toBe("shared");
    expect(productsScopeByApi.get("product_attribute_value")).toBe("shared");
    expect(productsScopeByApi.get("product_category")).toBe("company");
    expect(productsScopeByApi.get("product")).toBe("company");
    expect(productsScopeByApi.get("product_variant")).toBe("company");
    expect(productsScopeByApi.get("product_packaging")).toBe("company");

    // Smoke-test legacy contacts models remain usable
    const legacyAccountRes = await app.inject({
      method: "POST",
      url: "/data/contacts/company_account",
      headers: dataHeaders(),
      payload: { name: "Legacy Account Ltd." },
    });
    expect(legacyAccountRes.statusCode, legacyAccountRes.body).toBe(201);
    const legacyAccountId = (legacyAccountRes.json() as { data: { id: string } }).data.id;

    const legacyContactRes = await app.inject({
      method: "POST",
      url: "/data/contacts/contact",
      headers: dataHeaders(),
      payload: {
        full_name: "Legacy Contact",
        email: "legacy@example.com",
        account_id: legacyAccountId,
      },
    });
    expect(legacyContactRes.statusCode, legacyContactRes.body).toBe(201);
  }, 30_000);

  it("D351: contacts.partner supports B2B/B2C hierarchy (parent_id -> child_ids), normalizes email lowercase, and blocks circular parent_id === id", async () => {
    const parentRes = await app.inject({
      method: "POST",
      url: "/data/contacts/partner",
      headers: dataHeaders(),
      payload: {
        company_type: "company",
        name: "Acme Holdings",
        email: "  INFO@ACME.EXAMPLE  ",
        is_customer: true,
      },
    });
    expect(parentRes.statusCode, parentRes.body).toBe(201);
    const parent = (parentRes.json() as { data: { id: string; email: string; updatedAt: string } })
      .data;
    expect(parent.email).toBe("info@acme.example");
    const parentEtag = String(parentRes.headers.etag ?? `"${parent.updatedAt}"`);

    const childRes = await app.inject({
      method: "POST",
      url: "/data/contacts/partner",
      headers: dataHeaders(),
      payload: {
        company_type: "person",
        name: "Sara Ali",
        email: "Sara.Ali@ACME.Example",
        parent_id: parent.id,
        is_customer: true,
      },
    });
    expect(childRes.statusCode, childRes.body).toBe(201);
    const child = (
      childRes.json() as { data: { id: string; email: string; parent_id: string | null } }
    ).data;
    expect(child.email).toBe("sara.ali@acme.example");
    expect(child.parent_id).toBe(parent.id);

    // Circular parent_id === id must be aborted on update
    const circularRes = await app.inject({
      method: "PATCH",
      url: `/data/contacts/partner/${parent.id}`,
      headers: {
        ...dataHeaders(),
        "if-match": parentEtag,
      },
      payload: {
        parent_id: parent.id,
      },
    });
    expect(circularRes.statusCode, circularRes.body).toBeGreaterThanOrEqual(400);
    expect(circularRes.body).toContain("own parent");
  }, 30_000);

  it("D352: contacts seed_contact_defaults action seeds default titles and tags idempotently without duplicating on re-run", async () => {
    const firstRunRes = await app.inject({
      method: "POST",
      url: "/data/contacts/partner/actions/seed_contact_defaults",
      headers: dataHeaders(),
      payload: {},
    });
    expect(firstRunRes.statusCode, firstRunRes.body).toBe(200);
    const firstParsed = ActionExecuteResponseSchema.parse(firstRunRes.json());
    expect(firstParsed.result).toMatchObject({ createdTitles: 5, createdTags: 5 });

    const secondRunRes = await app.inject({
      method: "POST",
      url: "/data/contacts/partner/actions/seed_contact_defaults",
      headers: dataHeaders(),
      payload: {},
    });
    expect(secondRunRes.statusCode, secondRunRes.body).toBe(200);
    const secondParsed = ActionExecuteResponseSchema.parse(secondRunRes.json());
    expect(secondParsed.result).toMatchObject({ createdTitles: 0, createdTags: 0 });

    const titlesRes = await app.inject({
      method: "GET",
      url: "/data/contacts/contact_title",
      headers: dataHeaders(),
    });
    expect(titlesRes.statusCode, titlesRes.body).toBe(200);
    expect((titlesRes.json() as { data: unknown[] }).data).toHaveLength(5);

    const tagsRes = await app.inject({
      method: "GET",
      url: "/data/contacts/partner_tag",
      headers: dataHeaders(),
    });
    expect(tagsRes.statusCode, tagsRes.body).toBe(200);
    expect((tagsRes.json() as { data: unknown[] }).data).toHaveLength(5);
  }, 30_000);

  it("D353: products seed_product_defaults action seeds UoM categories, UoMs, and base category tree idempotently", async () => {
    const firstRunRes = await app.inject({
      method: "POST",
      url: "/data/products/product/actions/seed_product_defaults",
      headers: dataHeaders(),
      payload: {},
    });
    expect(firstRunRes.statusCode, firstRunRes.body).toBe(200);
    const firstParsed = ActionExecuteResponseSchema.parse(firstRunRes.json());
    expect(firstParsed.result).toMatchObject({
      seededCategories: 5,
      seededUoms: 10,
      seededProductCategories: 5,
    });

    const secondRunRes = await app.inject({
      method: "POST",
      url: "/data/products/product/actions/seed_product_defaults",
      headers: dataHeaders(),
      payload: {},
    });
    expect(secondRunRes.statusCode, secondRunRes.body).toBe(200);
    const secondParsed = ActionExecuteResponseSchema.parse(secondRunRes.json());
    expect(secondParsed.result).toMatchObject({
      seededCategories: 0,
      seededUoms: 0,
      seededProductCategories: 0,
    });

    const uomCatRes = await app.inject({
      method: "GET",
      url: "/data/products/uom_category",
      headers: dataHeaders(),
    });
    expect(uomCatRes.statusCode, uomCatRes.body).toBe(200);
    expect((uomCatRes.json() as { data: unknown[] }).data).toHaveLength(5);

    const uomRes = await app.inject({
      method: "GET",
      url: "/data/products/uom",
      headers: dataHeaders(),
    });
    expect(uomRes.statusCode, uomRes.body).toBe(200);
    expect((uomRes.json() as { data: unknown[] }).data).toHaveLength(10);

    const prodCatRes = await app.inject({
      method: "GET",
      url: "/data/products/product_category",
      headers: dataHeaders(),
    });
    expect(prodCatRes.statusCode, prodCatRes.body).toBe(200);
    expect((prodCatRes.json() as { data: unknown[] }).data).toHaveLength(5);
  }, 30_000);

  it("D354: creating a products.product auto-creates 1 default product_variant, and generate_variants builds the variant matrix idempotently", async () => {
    // Look up seeded Units UoM and Goods category
    const uomRes = await app.inject({
      method: "GET",
      url: "/data/products/uom",
      headers: dataHeaders(),
    });
    expect(uomRes.statusCode, uomRes.body).toBe(200);
    const uoms = (uomRes.json() as { data: Array<{ id: string; name: string }> }).data;
    const unitsUom = uoms.find((u) => u.name === "Units");
    expect(unitsUom).toBeDefined();

    const catRes = await app.inject({
      method: "GET",
      url: "/data/products/product_category",
      headers: dataHeaders(),
    });
    expect(catRes.statusCode, catRes.body).toBe(200);
    const cats = (catRes.json() as { data: Array<{ id: string; complete_name: string }> }).data;
    const goodsCat = cats.find((c) => c.complete_name === "All / Goods");
    expect(goodsCat).toBeDefined();

    // Create attribute + values for variant matrix
    const attrRes = await app.inject({
      method: "POST",
      url: "/data/products/product_attribute",
      headers: dataHeaders(),
      payload: { name: "Color", display_type: "color" },
    });
    expect(attrRes.statusCode, attrRes.body).toBe(201);
    const colorAttrId = (attrRes.json() as { data: { id: string } }).data.id;

    const redRes = await app.inject({
      method: "POST",
      url: "/data/products/product_attribute_value",
      headers: dataHeaders(),
      payload: {
        attribute_id: colorAttrId,
        name: "Red",
        color_hex: "#dc2626",
        default_price_extra: "10.00",
      },
    });
    expect(redRes.statusCode, redRes.body).toBe(201);
    const redId = (redRes.json() as { data: { id: string } }).data.id;

    const blueRes = await app.inject({
      method: "POST",
      url: "/data/products/product_attribute_value",
      headers: dataHeaders(),
      payload: {
        attribute_id: colorAttrId,
        name: "Blue",
        color_hex: "#2563eb",
        default_price_extra: "15.00",
      },
    });
    expect(blueRes.statusCode, blueRes.body).toBe(201);
    const blueId = (blueRes.json() as { data: { id: string } }).data.id;

    // Create product -> after_create hook auto-creates default variant
    const productRes = await app.inject({
      method: "POST",
      url: "/data/products/product",
      headers: dataHeaders(),
      payload: {
        name: "Cotton T-Shirt",
        default_code: "TSHIRT-01",
        product_type: "storable",
        category_id: goodsCat?.id,
        uom_id: unitsUom?.id,
        list_price: "100.00",
        standard_cost: "45.00",
        tracking: "none",
      },
    });
    expect(productRes.statusCode, productRes.body).toBe(201);
    const productId = (productRes.json() as { data: { id: string } }).data.id;

    const initialVariantsRes = await app.inject({
      method: "GET",
      url: "/data/products/product_variant",
      headers: dataHeaders(),
    });
    expect(initialVariantsRes.statusCode, initialVariantsRes.body).toBe(200);
    const initialVariants = (
      initialVariantsRes.json() as {
        data: Array<{
          id: string;
          product_id: string;
          sku: string;
          is_default: boolean;
          effective_price: string;
        }>;
      }
    ).data.filter((v) => v.product_id === productId);
    expect(initialVariants).toHaveLength(1);
    expect(initialVariants[0]?.is_default).toBe(true);
    expect(initialVariants[0]?.sku).toBe("TSHIRT-01");
    expect(initialVariants[0]?.effective_price).toBe("100.00");

    // Generate matrix variants (first run creates 2, second run skips both)
    const combinations = [{ attribute_value_ids: [redId] }, { attribute_value_ids: [blueId] }];

    const gen1Res = await app.inject({
      method: "POST",
      url: `/data/products/product/${productId}/actions/generate_variants`,
      headers: dataHeaders(),
      payload: { params: { combinations } },
    });
    expect(gen1Res.statusCode, gen1Res.body).toBe(200);
    const gen1Parsed = ActionExecuteResponseSchema.parse(gen1Res.json());
    expect(gen1Parsed.result).toMatchObject({ createdCount: 2, skippedCount: 0 });

    const gen2Res = await app.inject({
      method: "POST",
      url: `/data/products/product/${productId}/actions/generate_variants`,
      headers: dataHeaders(),
      payload: { params: { combinations } },
    });
    expect(gen2Res.statusCode, gen2Res.body).toBe(200);
    const gen2Parsed = ActionExecuteResponseSchema.parse(gen2Res.json());
    expect(gen2Parsed.result).toMatchObject({ createdCount: 0, skippedCount: 2 });

    const allVariantsRes = await app.inject({
      method: "GET",
      url: "/data/products/product_variant",
      headers: dataHeaders(),
    });
    expect(allVariantsRes.statusCode, allVariantsRes.body).toBe(200);
    const allVariants = (
      allVariantsRes.json() as {
        data: Array<{ product_id: string; sku: string; effective_price: string }>;
      }
    ).data.filter((v) => v.product_id === productId);
    expect(allVariants).toHaveLength(3);
    expect(allVariants.map((v) => v.sku).sort()).toEqual([
      "TSHIRT-01",
      "TSHIRT-01-BLUE",
      "TSHIRT-01-RED",
    ]);
  }, 30_000);

  it("D355: uom_lib.convertUom converts within the same UoM category and rejects cross-category conversions cleanly", async () => {
    const createProbeRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        appId: productsAppId,
        name: "m69_uom_probe",
        label: "M69 UoM Probe",
        trigger: "action",
        sourceTs: [
          'import { convertUom } from "lib:uom_lib";',
          'const units = { name: "Units", category_id: "cat_units", uom_type: "reference", ratio: "1.000000", rounding: "1.0000" };',
          'const dozen = { name: "Dozen", category_id: "cat_units", uom_type: "bigger", ratio: "12.000000", rounding: "1.0000" };',
          'const kg = { name: "kg", category_id: "cat_weight", uom_type: "reference", ratio: "1.000000", rounding: "0.0100" };',
          'const g = { name: "g", category_id: "cat_weight", uom_type: "smaller", ratio: "0.001000", rounding: "0.0100" };',
          'const dozenToUnits = convertUom("2", dozen, units);',
          'const kgToGrams = convertUom("2.5", kg, g);',
          'let crossError = "";',
          "try {",
          '  convertUom("1", kg, units);',
          "} catch (err) {",
          "  crossError = err instanceof Error ? err.message : String(err);",
          "}",
          "return { dozenToUnits, kgToGrams, crossError };",
        ].join("\n"),
      },
    });
    expect(createProbeRes.statusCode, createProbeRes.body).toBe(201);
    const probeId = (createProbeRes.json() as { id: string }).id;

    const testRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${probeId}/test`,
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: { record: {} },
    });
    expect(testRes.statusCode, testRes.body).toBe(200);
    const dryRun = DryRunScriptResultSchema.parse(testRes.json());
    expect(dryRun.status, JSON.stringify(dryRun)).toBe("success");
    const result = dryRun.result as {
      dozenToUnits: number;
      kgToGrams: number;
      crossError: string;
    };
    expect(result.dozenToUnits).toBe(24);
    expect(result.kgToGrams).toBe(2500);
    expect(result.crossError).toContain("different UoM categories");
  }, 30_000);
});
