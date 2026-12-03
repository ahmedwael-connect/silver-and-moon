import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  AppLicenseDtoSchema,
  AppLicenseListResponseSchema,
  PackageApplyResponseSchema,
  PackagePlanResponseSchema,
  SMAPP_FORMAT_VERSION,
  SMAPP_LICENSE_FORMAT_VERSION,
  type SmappPackage,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { runPackageKeygenCli } from "../src/cli/package-keygen.js";
import { runPackageLicenseCli } from "../src/cli/package-license.js";
import { runPackageSignCli } from "../src/cli/package-sign.js";
import { createDb, type DbClient } from "../src/db/client.js";
import {
  generateEd25519Keypair,
  signLicenseToken,
  signSmappPackage,
  verifyLicenseToken,
  verifySmappPackageSignature,
} from "../src/packages/crypto.js";
import { SEALED_SOURCE_PLACEHOLDER } from "../src/packages/locks.js";
import { compileScriptSource } from "../src/scripting/compiler.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m8b-admin-01";
const USER_TOKEN = "test-only-dev-api-token-m8b-user-02";

function makeBasePackage(
  appApiName: string,
  version: string,
  compiledHookJs: string,
  extraField?: { apiName: string; label: string },
): SmappPackage {
  return {
    formatVersion: SMAPP_FORMAT_VERSION,
    manifest: {
      apiName: appApiName,
      label: "Paid Billing",
      version,
      description: "Commercial billing suite",
      author: "Acme Publisher",
      exportedAt: "2026-12-03T00:00:00.000Z",
      dependencies: [],
    },
    models: [
      {
        apiName: "invoice",
        label: "Invoice",
        scope: "shared",
        fields: [
          {
            apiName: "code",
            label: "Code",
            type: "text",
            required: true,
            unique: true,
            config: {},
          },
          ...(extraField
            ? [
                {
                  apiName: extraField.apiName,
                  label: extraField.label,
                  type: "text" as const,
                  required: false,
                  unique: false,
                  config: {},
                },
              ]
            : []),
        ],
        settings: {
          displayFieldApiName: "code",
          defaultColumnApiNames: ["code"],
        },
        indexes: [{ name: "ix_code", fieldApiNames: ["code"], isUnique: false }],
      },
    ],
    sequences: [
      {
        name: "inv_seq",
        label: "Invoice Seq",
        prefix: "INV-",
        suffix: "",
        padding: 4,
        step: 1,
        startValue: 1,
        resetPeriod: "none",
        enabled: true,
      },
    ],
    workflows: [],
    rules: [
      {
        modelApiName: "invoice",
        name: "code_not_empty",
        label: "Code Required",
        kind: "validation",
        expression: 'code != ""',
        message: "Code is required",
        enabled: true,
      },
    ],
    scripts: [
      {
        name: "tag_invoice",
        label: "Tag Invoice",
        trigger: "before_create",
        modelApiName: "invoice",
        sealed: true,
        compiledJs: compiledHookJs,
        enabled: true,
      },
    ],
    actions: [],
    wizards: [],
    printTemplates: [],
    dashboards: [],
    schedules: [],
  };
}

describe("M8b Signed & Locked Paid Apps, Safe Additive Extensions & Offline Licenses (B15-B24)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let prevTrustedEnv: string | undefined;

  const publisherKey = generateEd25519Keypair();
  const otherKey = generateEd25519Keypair();
  const untrustedKey = generateEd25519Keypair();

  let compiledHookV1 = "";
  let compiledHookV2 = "";
  let lockedAppId = "";
  let lockedModelId = "";
  let lockedFieldId = "";
  let lockedRuleId = "";
  let lockedScriptId = "";
  let lockedSequenceId = "";
  let lockedIndexId = "";

  const authAdmin = { authorization: `Bearer ${ADMIN_TOKEN}` };
  const authUser = { authorization: `Bearer ${USER_TOKEN}` };

  beforeAll(async () => {
    prevTrustedEnv = process.env.PACKAGE_TRUSTED_PUBLIC_KEYS;
    process.env.PACKAGE_TRUSTED_PUBLIC_KEYS = JSON.stringify([
      {
        keyId: publisherKey.keyId,
        publisher: "Acme Publisher",
        publicKeyPem: publisherKey.publicKeyPem,
      },
      {
        keyId: otherKey.keyId,
        publisher: "Other Publisher",
        publicKeyPem: otherKey.publicKeyPem,
      },
    ]);

    compiledHookV1 = await compileScriptSource(
      `return { code: String((ctx.record as { code?: string }).code ?? "") + "-V1" };`,
    );
    compiledHookV2 = await compileScriptSource(
      `return { code: String((ctx.record as { code?: string }).code ?? "") + "-V2" };`,
    );

    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);

    app = await buildApp({
      db,
      logger: false,
      enableDevAuth: true,
      devUsers: [
        { token: ADMIN_TOKEN, id: "dev-admin-m8b", roles: ["admin"] },
        { token: USER_TOKEN, id: "dev-user-m8b", roles: ["sales"] },
      ],
    });
    await app.ready();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (db) await db.destroy();
    if (testDb) await testDb.stop();
    if (prevTrustedEnv === undefined) {
      delete process.env.PACKAGE_TRUSTED_PUBLIC_KEYS;
    } else {
      process.env.PACKAGE_TRUSTED_PUBLIC_KEYS = prevTrustedEnv;
    }
  });

  it("B15: Ed25519 keygen, .smapp sign/verify, tampered payload -> PACKAGE_SIGNATURE_INVALID, untrusted key -> PACKAGE_KEY_UNTRUSTED", async () => {
    const trustedKeys = [
      {
        keyId: publisherKey.keyId,
        publisher: "Acme Publisher",
        publicKeyPem: publisherKey.publicKeyPem,
      },
    ];
    const pkg = makeBasePackage("sig_check_app", "1.0.0", compiledHookV1);
    const signed = signSmappPackage(pkg, {
      keyId: publisherKey.keyId,
      publisher: "Acme Publisher",
      privateKeyPem: publisherKey.privateKeyPem,
      locked: true,
      requiresLicense: false,
    });

    const verified = verifySmappPackageSignature(signed, trustedKeys);
    expect(verified.status).toBe("verified");
    expect(verified.locked).toBe(true);

    // Tamper payload
    const tampered: SmappPackage = {
      ...signed,
      manifest: { ...signed.manifest, label: "Tampered Label" },
    };
    const tamperedRes = verifySmappPackageSignature(tampered, trustedKeys);
    expect(tamperedRes.status).toBe("invalid");
    expect(tamperedRes.errorCode).toBe("PACKAGE_SIGNATURE_INVALID");

    const planTampered = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: authAdmin,
      payload: { package: tampered },
    });
    expect(planTampered.statusCode).toBe(200);
    const parsedPlan = PackagePlanResponseSchema.parse(planTampered.json());
    expect(parsedPlan.signatureStatus).toBe("invalid");
    expect(parsedPlan.blockers.some((b) => b.code === "PACKAGE_SIGNATURE_INVALID")).toBe(true);

    // Untrusted key
    const untrustedSigned = signSmappPackage(pkg, {
      keyId: untrustedKey.keyId,
      publisher: "Rogue",
      privateKeyPem: untrustedKey.privateKeyPem,
      locked: true,
      requiresLicense: false,
    });
    const planUntrusted = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: authAdmin,
      payload: { package: untrustedSigned },
    });
    expect(planUntrusted.statusCode).toBe(200);
    const parsedUntrusted = PackagePlanResponseSchema.parse(planUntrusted.json());
    expect(parsedUntrusted.signatureStatus).toBe("untrusted_key");
    expect(parsedUntrusted.blockers.some((b) => b.code === "PACKAGE_KEY_UNTRUSTED")).toBe(true);
  });

  it("B16: Installing signed locked package sets is_locked, publisher_key_id, publisher_name, and package_managed = true on vendor items", async () => {
    const pkg = makeBasePackage("paid_billing", "1.0.0", compiledHookV1);
    const signed = signSmappPackage(pkg, {
      keyId: publisherKey.keyId,
      publisher: "Acme Publisher",
      privateKeyPem: publisherKey.privateKeyPem,
      locked: true,
      requiresLicense: false,
    });

    const applyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: signed, confirmWarnings: true },
    });
    expect(applyRes.statusCode).toBe(200);
    const applied = PackageApplyResponseSchema.parse(applyRes.json());
    expect(applied.plan.signatureStatus).toBe("verified");
    expect(applied.plan.locked).toBe(true);

    lockedAppId = applied.install.appId;

    const overviewRes = await app.inject({
      method: "GET",
      url: "/meta/overview",
      headers: authAdmin,
    });
    expect(overviewRes.statusCode).toBe(200);
    const overview = overviewRes.json() as {
      apps: Array<{
        id: string;
        isLocked?: boolean;
        publisherKeyId?: string | null;
        publisherName?: string | null;
        models: Array<{ id: string; apiName: string; packageManaged?: boolean }>;
      }>;
    };
    const paidApp = overview.apps.find((a) => a.id === lockedAppId);
    expect(paidApp?.isLocked).toBe(true);
    expect(paidApp?.publisherKeyId).toBe(publisherKey.keyId);
    expect(paidApp?.publisherName).toBe("Acme Publisher");

    const invModel = paidApp?.models.find((m) => m.apiName === "invoice");
    expect(invModel?.packageManaged).toBe(true);
    if (!invModel) throw new Error("Expected invoice model");
    lockedModelId = invModel.id;

    const modelRes = await app.inject({
      method: "GET",
      url: `/meta/models/${lockedModelId}`,
      headers: authAdmin,
    });
    expect(modelRes.statusCode).toBe(200);
    const modelJson = modelRes.json() as {
      packageManaged?: boolean;
      fields: Array<{ id: string; apiName: string; packageManaged?: boolean }>;
    };
    expect(modelJson.packageManaged).toBe(true);
    const codeField = modelJson.fields.find((f) => f.apiName === "code");
    expect(codeField?.packageManaged).toBe(true);
    if (!codeField) throw new Error("Expected code field");
    lockedFieldId = codeField.id;

    const rulesRes = await app.inject({
      method: "GET",
      url: `/meta/rules?modelId=${lockedModelId}`,
      headers: authAdmin,
    });
    const rulesJson = rulesRes.json() as { data: Array<{ id: string; packageManaged?: boolean }> };
    expect(rulesJson.data[0]?.packageManaged).toBe(true);
    if (!rulesJson.data[0]) throw new Error("Expected rule");
    lockedRuleId = rulesJson.data[0].id;

    const seqsRes = await app.inject({
      method: "GET",
      url: `/meta/sequences?appId=${lockedAppId}`,
      headers: authAdmin,
    });
    const seqsJson = seqsRes.json() as { data: Array<{ id: string; packageManaged?: boolean }> };
    expect(seqsJson.data[0]?.packageManaged).toBe(true);
    if (!seqsJson.data[0]) throw new Error("Expected sequence");
    lockedSequenceId = seqsJson.data[0].id;

    const idxRes = await app.inject({
      method: "GET",
      url: `/meta/models/${lockedModelId}/indexes`,
      headers: authAdmin,
    });
    const idxJson = idxRes.json() as { indexes: Array<{ id: string; packageManaged?: boolean }> };
    expect(idxJson.indexes[0]?.packageManaged).toBe(true);
    if (!idxJson.indexes[0]) throw new Error("Expected index");
    lockedIndexId = idxJson.indexes[0].id;
  });

  it("B17: Sealed scripts store compiledJs, redact sourceTs in Builder & version endpoints, and still execute at runtime", async () => {
    const scriptsRes = await app.inject({
      method: "GET",
      url: `/meta/scripts?appId=${lockedAppId}`,
      headers: authAdmin,
    });
    expect(scriptsRes.statusCode).toBe(200);
    const scriptsJson = scriptsRes.json() as {
      data: Array<{ id: string; sealed?: boolean; packageManaged?: boolean; sourceTs: string }>;
    };
    expect(scriptsJson.data).toHaveLength(1);
    const sc = scriptsJson.data[0];
    if (!sc) throw new Error("Expected script");
    expect(sc.sealed).toBe(true);
    expect(sc.packageManaged).toBe(true);
    expect(sc.sourceTs).toBe(SEALED_SOURCE_PLACEHOLDER);
    lockedScriptId = sc.id;

    const versionsRes = await app.inject({
      method: "GET",
      url: `/meta/scripts/${lockedScriptId}/versions`,
      headers: authAdmin,
    });
    expect(versionsRes.statusCode).toBe(200);
    const versionsJson = versionsRes.json() as { data: Array<{ sourceTs: string }> };
    expect(versionsJson.data).toHaveLength(0);

    // Grant admin permission & execute before_create sealed script at runtime
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: authAdmin,
      payload: {
        role: "admin",
        modelId: lockedModelId,
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: true,
      },
    });

    const createRecRes = await app.inject({
      method: "POST",
      url: "/data/paid_billing/invoice",
      headers: authAdmin,
      payload: { code: "INV100" },
    });
    expect(createRecRes.statusCode).toBe(201);
    const created = createRecRes.json() as { data: { code: string } };
    expect(created.data.code).toBe("INV100-V1");
  });

  it("B18: Locked app rename/export blocked (403 APP_LOCKED); editing/deleting package_managed=true items blocked", async () => {
    // Rename app
    const renameRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${lockedAppId}/rename`,
      headers: authAdmin,
      payload: { label: "Hacked" },
    });
    expect(renameRes.statusCode).toBe(403);
    expect((renameRes.json() as { error: { code: string } }).error.code).toBe("APP_LOCKED");

    // Export app
    const exportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${lockedAppId}/export`,
      headers: authAdmin,
      payload: {},
    });
    expect(exportRes.statusCode).toBe(403);
    expect((exportRes.json() as { error: { code: string } }).error.code).toBe("APP_LOCKED");

    // Archive vendor model
    const archiveModelRes = await app.inject({
      method: "POST",
      url: `/meta/models/${lockedModelId}/plan`,
      headers: authAdmin,
      payload: { archive: true },
    });
    expect(archiveModelRes.statusCode).toBe(403);
    expect((archiveModelRes.json() as { error: { code: string } }).error.code).toBe("APP_LOCKED");

    // Edit vendor field
    const editFieldRes = await app.inject({
      method: "POST",
      url: `/meta/models/${lockedModelId}/plan`,
      headers: authAdmin,
      payload: {
        apiName: "invoice",
        label: "Invoice",
        fields: [
          {
            id: lockedFieldId,
            apiName: "code",
            label: "Changed Code",
            type: "text",
            required: true,
            unique: true,
            config: {},
          },
        ],
      },
    });
    expect(editFieldRes.statusCode).toBe(403);
    expect((editFieldRes.json() as { error: { code: string } }).error.code).toBe("APP_LOCKED");

    // Delete vendor rule
    const delRuleRes = await app.inject({
      method: "DELETE",
      url: `/meta/rules/${lockedRuleId}`,
      headers: authAdmin,
    });
    expect(delRuleRes.statusCode).toBe(403);

    // Delete vendor script
    const delScriptRes = await app.inject({
      method: "DELETE",
      url: `/meta/scripts/${lockedScriptId}`,
      headers: authAdmin,
    });
    expect(delScriptRes.statusCode).toBe(403);

    // Delete vendor sequence
    const delSeqRes = await app.inject({
      method: "DELETE",
      url: `/meta/sequences/${lockedSequenceId}`,
      headers: authAdmin,
    });
    expect(delSeqRes.statusCode).toBe(403);

    // Delete vendor index
    const delIdxRes = await app.inject({
      method: "DELETE",
      url: `/meta/models/${lockedModelId}/indexes/${lockedIndexId}`,
      headers: authAdmin,
    });
    expect(delIdxRes.statusCode).toBe(403);
  });

  it("B19: Safe additive customer extensions: adding & editing/deleting package_managed=false fields/rules/scripts on locked app succeeds", async () => {
    // Add customer field to locked model
    const planAddField = await app.inject({
      method: "POST",
      url: `/meta/models/${lockedModelId}/plan`,
      headers: authAdmin,
      payload: {
        apiName: "invoice",
        label: "Invoice",
        fields: [
          {
            id: lockedFieldId,
            apiName: "code",
            label: "Code",
            type: "text",
            required: true,
            unique: true,
            config: {},
          },
          {
            clientKey: "cust_notes",
            apiName: "customer_notes",
            label: "Customer Notes",
            type: "text",
            required: false,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(planAddField.statusCode).toBe(200);
    const planJson = planAddField.json() as { planHash: string };

    const applyAddField = await app.inject({
      method: "POST",
      url: `/meta/models/${lockedModelId}/apply`,
      headers: authAdmin,
      payload: {
        planHash: planJson.planHash,
        desiredSpec: {
          apiName: "invoice",
          label: "Invoice",
          fields: [
            {
              id: lockedFieldId,
              apiName: "code",
              label: "Code",
              type: "text",
              required: true,
              unique: true,
              config: {},
            },
            {
              clientKey: "cust_notes",
              apiName: "customer_notes",
              label: "Customer Notes",
              type: "text",
              required: false,
              unique: false,
              config: {},
            },
          ],
        },
      },
    });
    expect(applyAddField.statusCode).toBe(200);

    // Add & delete customer rule
    const createCustRule = await app.inject({
      method: "POST",
      url: "/meta/rules",
      headers: authAdmin,
      payload: {
        appId: lockedAppId,
        modelId: lockedModelId,
        name: "cust_note_check",
        label: "Customer Note Check",
        kind: "validation",
        expression: "true",
        message: "ok",
        enabled: true,
      },
    });
    expect(createCustRule.statusCode).toBe(201);
    const custRule = createCustRule.json() as { id: string; packageManaged?: boolean };
    expect(custRule.packageManaged).toBe(false);

    const delCustRule = await app.inject({
      method: "DELETE",
      url: `/meta/rules/${custRule.id}`,
      headers: authAdmin,
    });
    expect(delCustRule.statusCode).toBe(204);

    // Add & delete customer script
    const createCustScript = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: authAdmin,
      payload: {
        appId: lockedAppId,
        modelId: lockedModelId,
        name: "cust_helper",
        label: "Customer Helper",
        trigger: "action",
        sourceTs: "function run() {}",
        enabled: true,
      },
    });
    expect(createCustScript.statusCode).toBe(201);
    const custScript = createCustScript.json() as { id: string; packageManaged?: boolean };
    expect(custScript.packageManaged).toBe(false);

    const delCustScript = await app.inject({
      method: "DELETE",
      url: `/meta/scripts/${custScript.id}`,
      headers: authAdmin,
    });
    expect(delCustScript.statusCode).toBe(204);
  });

  it("B20: Locked app upgrade: wrong publisher key -> PACKAGE_PUBLISHER_MISMATCH; same publisher valid sig upgrades vendor items & keeps extensions", async () => {
    const v2Pkg = makeBasePackage("paid_billing", "1.1.0", compiledHookV2, {
      apiName: "vendor_tax",
      label: "Vendor Tax",
    });

    // Wrong publisher key
    const wrongSigned = signSmappPackage(v2Pkg, {
      keyId: otherKey.keyId,
      publisher: "Other Publisher",
      privateKeyPem: otherKey.privateKeyPem,
      locked: true,
      requiresLicense: false,
    });

    const wrongPlanRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: authAdmin,
      payload: { package: wrongSigned },
    });
    expect(wrongPlanRes.statusCode).toBe(200);
    const wrongPlan = PackagePlanResponseSchema.parse(wrongPlanRes.json());
    expect(wrongPlan.blockers.some((b) => b.code === "PACKAGE_PUBLISHER_MISMATCH")).toBe(true);

    // Same publisher valid signature
    const validV2 = signSmappPackage(v2Pkg, {
      keyId: publisherKey.keyId,
      publisher: "Acme Publisher",
      privateKeyPem: publisherKey.privateKeyPem,
      locked: true,
      requiresLicense: false,
    });

    const upgradeRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: validV2, confirmWarnings: true },
    });
    expect(upgradeRes.statusCode).toBe(200);

    // Customer-added field preserved (packageManaged = false), vendor field added (packageManaged = true)
    const modelRes = await app.inject({
      method: "GET",
      url: `/meta/models/${lockedModelId}`,
      headers: authAdmin,
    });
    const modelJson = modelRes.json() as {
      fields: Array<{ apiName: string; packageManaged?: boolean }>;
    };
    const custField = modelJson.fields.find((f) => f.apiName === "customer_notes");
    const vendorTax = modelJson.fields.find((f) => f.apiName === "vendor_tax");
    expect(custField?.packageManaged).toBe(false);
    expect(vendorTax?.packageManaged).toBe(true);

    // Upgraded sealed script version history is also redacted
    const versionsAfterUpgrade = await app.inject({
      method: "GET",
      url: `/meta/scripts/${lockedScriptId}/versions`,
      headers: authAdmin,
    });
    expect(versionsAfterUpgrade.statusCode).toBe(200);
    const vJson = versionsAfterUpgrade.json() as { data: Array<{ sourceTs: string }> };
    expect(vJson.data.length).toBeGreaterThanOrEqual(1);
    expect(vJson.data[0]?.sourceTs).toBe(SEALED_SOURCE_PLACEHOLDER);

    // Upgraded sealed script executes V2
    const createRecRes = await app.inject({
      method: "POST",
      url: "/data/paid_billing/invoice",
      headers: authAdmin,
      payload: { code: "INV200" },
    });
    expect(createRecRes.statusCode).toBe(201);
    expect((createRecRes.json() as { data: { code: string } }).data.code).toBe("INV200-V2");
  });

  it("B21: Offline license enforcement on apply: requiresLicense=true blocks without valid license (PACKAGE_LICENSE_REQUIRED) and succeeds with one", async () => {
    const licensedPkg = makeBasePackage("licensed_erp", "1.0.0", compiledHookV1);
    const signed = signSmappPackage(licensedPkg, {
      keyId: publisherKey.keyId,
      publisher: "Acme Publisher",
      privateKeyPem: publisherKey.privateKeyPem,
      locked: true,
      requiresLicense: true,
    });

    // Plan without license -> PACKAGE_LICENSE_REQUIRED
    const planNoLic = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: authAdmin,
      payload: { package: signed },
    });
    expect(planNoLic.statusCode).toBe(200);
    const parsedNoLic = PackagePlanResponseSchema.parse(planNoLic.json());
    expect(parsedNoLic.requiresLicense).toBe(true);
    expect(parsedNoLic.licenseStatus).toBe("missing");
    expect(parsedNoLic.blockers.some((b) => b.code === "PACKAGE_LICENSE_REQUIRED")).toBe(true);

    // Apply without license -> 403 PACKAGE_LICENSE_REQUIRED
    const applyNoLic = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: signed, confirmWarnings: true },
    });
    expect(applyNoLic.statusCode).toBe(403);
    expect((applyNoLic.json() as { error: { code: string } }).error.code).toBe(
      "PACKAGE_LICENSE_REQUIRED",
    );

    // Sign valid offline license token
    const licenseToken = signLicenseToken(
      {
        formatVersion: SMAPP_LICENSE_FORMAT_VERSION,
        appApiName: "licensed_erp",
        licensee: "Cairo Traders Ltd",
        issuedAt: "2026-12-03T00:00:00.000Z",
        expiresAt: "2030-01-01T00:00:00.000Z",
        maxCompanies: 5,
      },
      { keyId: publisherKey.keyId, privateKeyPem: publisherKey.privateKeyPem },
    );

    const applyWithLic = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: signed, confirmWarnings: true, licenseToken },
    });
    expect(applyWithLic.statusCode).toBe(200);
    const applied = PackageApplyResponseSchema.parse(applyWithLic.json());
    expect(applied.plan.licenseStatus).toBe("valid");
  });

  it("B22: License token validation: invalid signature -> PACKAGE_LICENSE_INVALID, expired -> PACKAGE_LICENSE_EXPIRED, maxCompanies exceeded", async () => {
    const trustedKeys = [
      {
        keyId: publisherKey.keyId,
        publisher: "Acme Publisher",
        publicKeyPem: publisherKey.publicKeyPem,
      },
    ];

    const validToken = signLicenseToken(
      {
        formatVersion: SMAPP_LICENSE_FORMAT_VERSION,
        appApiName: "licensed_erp",
        licensee: "Cairo Traders",
        issuedAt: "2026-12-03T00:00:00.000Z",
        expiresAt: "2030-01-01T00:00:00.000Z",
        maxCompanies: 2,
      },
      { keyId: publisherKey.keyId, privateKeyPem: publisherKey.privateKeyPem },
    );

    // Invalid signature (tampered licensee)
    const tamperedRes = verifyLicenseToken(
      { ...validToken, licensee: "Someone Else" },
      "licensed_erp",
      trustedKeys,
      1,
    );
    expect(tamperedRes.status).toBe("invalid");
    expect(tamperedRes.errorCode).toBe("PACKAGE_LICENSE_INVALID");

    // Expired license
    const expiredToken = signLicenseToken(
      {
        formatVersion: SMAPP_LICENSE_FORMAT_VERSION,
        appApiName: "licensed_erp",
        licensee: "Cairo Traders",
        issuedAt: "2020-01-01T00:00:00.000Z",
        expiresAt: "2021-01-01T00:00:00.000Z",
      },
      { keyId: publisherKey.keyId, privateKeyPem: publisherKey.privateKeyPem },
    );
    const expiredRes = verifyLicenseToken(expiredToken, "licensed_erp", trustedKeys, 1);
    expect(expiredRes.status).toBe("expired");
    expect(expiredRes.errorCode).toBe("PACKAGE_LICENSE_EXPIRED");

    // maxCompanies exceeded
    const limitRes = verifyLicenseToken(validToken, "licensed_erp", trustedKeys, 3);
    expect(limitRes.status).toBe("company_limit_exceeded");
    expect(limitRes.errorCode).toBe("PACKAGE_LICENSE_INVALID");
  });

  it("B23: License CRUD routes: GET /meta/packages/licenses, PUT /meta/apps/:appId/license, DELETE /meta/apps/:appId/license & non-admin 403", async () => {
    const nonAdminRes = await app.inject({
      method: "GET",
      url: "/meta/packages/licenses",
      headers: authUser,
    });
    expect(nonAdminRes.statusCode).toBe(403);

    const listRes = await app.inject({
      method: "GET",
      url: "/meta/packages/licenses",
      headers: authAdmin,
    });
    expect(listRes.statusCode).toBe(200);
    const listJson = AppLicenseListResponseSchema.parse(listRes.json());
    expect(listJson.data.length).toBeGreaterThanOrEqual(1);
    const lic = listJson.data.find((l) => l.appApiName === "licensed_erp");
    if (!lic) throw new Error("Expected license");
    expect(lic.status).toBe("valid");
    expect(lic.licensee).toBe("Cairo Traders Ltd");

    // Renew via PUT
    const renewedToken = signLicenseToken(
      {
        formatVersion: SMAPP_LICENSE_FORMAT_VERSION,
        appApiName: "licensed_erp",
        licensee: "Cairo Traders Renewed",
        issuedAt: "2026-12-03T00:00:00.000Z",
        expiresAt: "2032-01-01T00:00:00.000Z",
        maxCompanies: 10,
      },
      { keyId: publisherKey.keyId, privateKeyPem: publisherKey.privateKeyPem },
    );

    const putRes = await app.inject({
      method: "PUT",
      url: `/meta/apps/${lic.appId}/license`,
      headers: authAdmin,
      payload: { licenseToken: renewedToken },
    });
    expect(putRes.statusCode).toBe(200);
    const updatedLic = AppLicenseDtoSchema.parse(putRes.json());
    expect(updatedLic.licensee).toBe("Cairo Traders Renewed");
    expect(updatedLic.maxCompanies).toBe(10);

    // Delete via DELETE
    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/apps/${lic.appId}/license`,
      headers: authAdmin,
    });
    expect(delRes.statusCode).toBe(200);
  });

  it("B24: Publisher CLIs (package:keygen, package:sign, package:license) execute end-to-end", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-m8b-cli-"));
    try {
      await runPackageKeygenCli(["--out-dir", tmpDir]);
      const files = fs.readdirSync(tmpDir);
      const pubFile = files.find((f) => f.endsWith(".pub.pem"));
      const privFile = files.find((f) => f.endsWith(".priv.pem"));
      expect(pubFile).toBeDefined();
      expect(privFile).toBeDefined();
      if (!pubFile || !privFile) throw new Error("Expected key files");
      const cliKeyId = pubFile.replace(".pub.pem", "");
      const pubPem = fs.readFileSync(path.join(tmpDir, pubFile), "utf8");
      const privPath = path.join(tmpDir, privFile);

      const rawPkg: SmappPackage = {
        ...makeBasePackage("cli_demo_app", "1.0.0", compiledHookV1),
        scripts: [
          {
            name: "cli_hook",
            label: "CLI Hook",
            trigger: "before_create",
            modelApiName: "invoice",
            sourceTs: "function run(ctx: ScriptContext) { ctx.record.code = 'CLI'; }",
            enabled: true,
          },
        ],
      };
      const inPath = path.join(tmpDir, "in.smapp.json");
      const outPath = path.join(tmpDir, "out.smapp.json");
      fs.writeFileSync(inPath, JSON.stringify(rawPkg), "utf8");

      const signed = await runPackageSignCli([
        "--in",
        inPath,
        "--out",
        outPath,
        "--key-id",
        cliKeyId,
        "--publisher",
        "CLI Publisher",
        "--private-key",
        privPath,
        "--locked",
        "--seal-scripts",
        "--requires-license",
      ]);

      expect(fs.existsSync(outPath)).toBe(true);
      expect(signed.signature?.locked).toBe(true);
      expect(signed.signature?.requiresLicense).toBe(true);
      expect(signed.scripts[0]?.sealed).toBe(true);
      expect(signed.scripts[0]?.sourceTs).toBeUndefined();
      expect(signed.scripts[0]?.compiledJs).toBeTruthy();

      const sigVerify = verifySmappPackageSignature(signed, [
        { keyId: cliKeyId, publisher: "CLI Publisher", publicKeyPem: pubPem },
      ]);
      expect(sigVerify.status).toBe("verified");

      const licOutPath = path.join(tmpDir, "license.json");
      const licToken = await runPackageLicenseCli([
        "--app",
        "cli_demo_app",
        "--licensee",
        "CLI Buyer",
        "--key-id",
        cliKeyId,
        "--private-key",
        privPath,
        "--max-companies",
        "3",
        "--out",
        licOutPath,
      ]);
      expect(fs.existsSync(licOutPath)).toBe(true);
      const licVerify = verifyLicenseToken(
        licToken,
        "cli_demo_app",
        [{ keyId: cliKeyId, publisher: "CLI Publisher", publicKeyPem: pubPem }],
        1,
      );
      expect(licVerify.status).toBe("valid");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
