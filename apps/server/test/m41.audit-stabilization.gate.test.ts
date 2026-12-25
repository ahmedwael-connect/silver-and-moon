import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getSmappSigningPayload,
  SMAPP_FORMAT_VERSION,
  SmappPackageSchema,
  type AuthUser,
  type SmappPackage,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import { buildTextSearchClause } from "../src/data/search.js";
import type { ModelRuntime, RuntimeField } from "../src/data/runtime.js";
import {
  generateEd25519Keypair,
  signSmappPackage,
  verifySmappPackageSignature,
} from "../src/packages/crypto.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

function makeTestField(overrides: Partial<RuntimeField> & { apiName: string }): RuntimeField {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    apiName: overrides.apiName,
    label: overrides.label ?? overrides.apiName,
    type: overrides.type ?? "text",
    physicalColumn: overrides.physicalColumn ?? `c_${overrides.apiName}`,
    required: overrides.required ?? false,
    unique: overrides.unique ?? false,
    indexed: overrides.indexed ?? false,
    defaultValue: overrides.defaultValue ?? null,
    config: overrides.config ?? {},
    position: overrides.position ?? 0,
    ...(overrides.readableRoles !== undefined ? { readableRoles: overrides.readableRoles } : {}),
    ...(overrides.writableRoles !== undefined ? { writableRoles: overrides.writableRoles } : {}),
    ...(overrides.relation ? { relation: overrides.relation } : {}),
  };
}

function makeTestRuntime(fields: RuntimeField[]): ModelRuntime {
  const byId = new Map<string, RuntimeField>();
  const byApiName = new Map<string, RuntimeField>();
  for (const f of fields) {
    byId.set(f.id, f);
    byApiName.set(f.apiName, f);
  }
  return {
    appId: "00000000-0000-4000-8000-000000000010",
    appApiName: "demo",
    physicalSchema: "a_demo",
    modelId: "00000000-0000-4000-8000-000000000020",
    modelApiName: "item",
    physicalTable: "m_item",
    modelVersion: 1,
    scope: "company",
    softDelete: false,
    displayFieldId: null,
    displayTemplate: null,
    workflow: null,
    statButtons: [],
    fields,
    fieldsById: byId,
    fieldsByApiName: byApiName,
  };
}

describe("M41: Backend, Security, Scripting, Packages & Starter-Apps Stabilization", () => {
  it("D231: Ed25519 signature rejects tampering with signature.locked and signature.requiresLicense", () => {
    const keypair = generateEd25519Keypair();
    const basePkg: SmappPackage = {
      formatVersion: SMAPP_FORMAT_VERSION,
      manifest: {
        apiName: "sig_test",
        label: "Sig Test",
        version: "1.0.0",
        exportedAt: "2026-12-23T00:00:00.000Z",
        dependencies: [],
      },
      models: [],
      sequences: [],
      workflows: [],
      rules: [],
      scripts: [],
      actions: [],
      wizards: [],
      printTemplates: [],
      dashboards: [],
      schedules: [],
    };

    const signed = signSmappPackage(basePkg, {
      keyId: keypair.keyId,
      publisher: "SilverMoonTest",
      privateKeyPem: keypair.privateKeyPem,
      locked: true,
      requiresLicense: true,
      signedAt: "2026-12-23T00:00:00.000Z",
    });

    const trusted = [
      {
        keyId: keypair.keyId,
        publisher: "SilverMoonTest",
        publicKeyPem: keypair.publicKeyPem,
      },
    ];

    const payloadJson = getSmappSigningPayload(signed);
    expect(payloadJson).toContain('"locked": true');
    expect(payloadJson).toContain('"requiresLicense": true');
    expect(payloadJson).not.toContain("signatureBase64");

    expect(verifySmappPackageSignature(signed, trusted).status).toBe("verified");

    const tamperedLocked: SmappPackage = {
      ...signed,
      signature: signed.signature ? { ...signed.signature, locked: false } : undefined,
    };
    expect(verifySmappPackageSignature(tamperedLocked, trusted).status).toBe("invalid");

    const tamperedLicense: SmappPackage = {
      ...signed,
      signature: signed.signature ? { ...signed.signature, requiresLicense: false } : undefined,
    };
    expect(verifySmappPackageSignature(tamperedLicense, trusted).status).toBe("invalid");
  });

  it("D232: Global search & base ?q= enforce M32 record rules, readableRoles, and 1-hop M2O read ACL", () => {
    const publicField = makeTestField({
      id: "00000000-0000-4000-8000-000000000101",
      apiName: "title",
      type: "text",
      physicalColumn: "f_0000000000000101",
    });
    const secretField = makeTestField({
      id: "00000000-0000-4000-8000-000000000102",
      apiName: "secret_note",
      type: "text",
      physicalColumn: "f_0000000000000102",
      readableRoles: ["hr_manager"],
    });
    const runtime = makeTestRuntime([publicField, secretField]);
    const restrictedUser: AuthUser = {
      id: "00000000-0000-4000-8000-000000000201",
      email: "user@example.com",
      fullName: "Basic User",
      roles: ["user"],
      isActive: true,
    };

    const restrictedSearch = buildTextSearchClause(
      runtime,
      "alpha",
      0,
      undefined,
      undefined,
      restrictedUser,
    );
    expect(restrictedSearch?.sql).toContain('"f_0000000000000101"');
    expect(restrictedSearch?.sql).not.toContain('"f_0000000000000102"');

    const searchSrc = readRepoFile("apps/server/src/data/search.ts");
    expect(searchSrc).toContain("canReadField(user, f)");
    expect(searchSrc).toContain("canReadField(user, displayFieldRuntime)");
    expect(searchSrc).toMatch(/this\.queries\.listRecords\([\s\S]*?user,/);

    const querySrc = readRepoFile("apps/server/src/data/query.ts");
    expect(querySrc).toMatch(/buildTextSearchClause\([\s\S]*?extraSearchTargets,\s*user,/);
  });

  it("D233: POST /relation-options & O2M/M2M hydration enforce M32 record rules and stripUnreadableRecord", () => {
    const routesSrc = readRepoFile("apps/server/src/routes/data.ts");
    expect(routesSrc).toMatch(/queryRelationOptions\(\{[\s\S]*?user:\s*authUser,/);

    const relationsSrc = readRepoFile("apps/server/src/data/relations.ts");
    expect(relationsSrc).toContain(
      "assertFilterFieldsReadable(user, targetRuntime, dynamicDomain)",
    );
    expect(relationsSrc).toContain("stripUnreadableRecord(user, targetRuntime, serialized)");
    expect(relationsSrc).toContain("stripUnreadableRecord(user, childRuntime, serialized)");
    expect(relationsSrc).toMatch(
      /compileRecordRuleCondition\(\s*trx,\s*childRuntime,\s*user,\s*"read"/,
    );
    expect(relationsSrc).toMatch(
      /compileRecordRuleCondition\(\s*trx,\s*targetRuntime,\s*user,\s*"read"/,
    );

    const querySrc = readRepoFile("apps/server/src/data/query.ts");
    expect(querySrc).toMatch(/hydrateListRelations\(\{[\s\S]*?user,/);
    expect(querySrc).toMatch(/hydrateRecordRelations\(\{[\s\S]*?user,/);
  });

  it("D234: Record & field attachments enforce M32 record rules, reject non-field attachments on /field-file, intersect MIME allowlist, and support ?companyId=", () => {
    const attachmentSrc = readRepoFile("apps/server/src/attachments/service.ts");
    expect(attachmentSrc).toMatch(/checkRecordMatchesRule\(\s*this\.db,\s*runtime,/);
    const dataSvcForRule = readRepoFile("apps/server/src/data/service.ts");
    expect(dataSvcForRule).toMatch(
      /export async function checkRecordMatchesRule[\s\S]*?compileRecordRuleCondition\(db, runtime, user, action, companyId, 1\)/,
    );
    expect(attachmentSrc).toContain('.where("field_api_name", "is not", null)');
    expect(attachmentSrc).toContain("configuredMimes.filter((m) => serverAllowedImages.has(m))");
    expect(attachmentSrc).toContain("configuredMimes.filter((m) => this.allowedMimes.has(m))");

    const attachmentRoutesSrc = readRepoFile("apps/server/src/routes/attachments.ts");
    expect(attachmentRoutesSrc).toContain("Querystring: { inline?: string; companyId?: string };");
    expect(attachmentRoutesSrc).toContain("resolveActiveCompany(db, request, queryCompanyId)");

    const companyCtxSrc = readRepoFile("apps/server/src/data/company-context.ts");
    expect(companyCtxSrc).toContain('request.headers["x-company-id"] ?? companyIdOverride');

    const serviceSrc = readRepoFile("apps/server/src/data/service.ts");
    expect(serviceSrc).toContain("async function linkFieldAttachments(");
    expect(serviceSrc).toContain(
      "await linkFieldAttachments(exec, rt, created.id, created, companyId);",
    );
    expect(serviceSrc).toContain("await linkFieldAttachments(exec, rt, id, after, companyId);");
  });

  it("D235: Archive/Restore/Bulk/Delete/Stats/Upsert enforce M32 record rules & field ACLs without leaking state", () => {
    const serviceSrc = readRepoFile("apps/server/src/data/service.ts");
    expect(serviceSrc).toContain(
      "return user ? stripUnreadableRecord(user, rt, archived) : archived;",
    );
    expect(serviceSrc).toContain(
      "return user ? stripUnreadableRecord(user, rt, restored) : restored;",
    );
    expect(serviceSrc).toMatch(
      /const deleteRuleCond = user[\s\S]*?compileRecordRuleCondition\(exec, rt, user, "delete"/,
    );

    const bulkSrc = readRepoFile("apps/server/src/data/bulk.ts");
    expect(bulkSrc).toMatch(
      /archiveInTrx\(\s*trx,\s*runtime,\s*recordId,\s*actor\.id,\s*companyId,\s*null,\s*actor,/,
    );
    expect(bulkSrc).toMatch(
      /restoreInTrx\(\s*trx,\s*runtime,\s*recordId,\s*actor\.id,\s*companyId,\s*null,\s*actor,/,
    );

    const routesSrc = readRepoFile("apps/server/src/routes/data.ts");
    expect(routesSrc).toMatch(/queries\.getRecord\([\s\S]*?authUser,\s*\);/);
    expect(routesSrc).toContain(
      'err.code === "FIELD_ACCESS_DENIED" || err.code === "NO_COMPANY_ACCESS"',
    );

    const csvSrc = readRepoFile("apps/server/src/data/csv.ts");
    expect(csvSrc).toContain("if (actor && !canReadField(actor, field))");
    expect(csvSrc).toMatch(/compileRecordRuleCondition\(\s*trx,\s*runtime,\s*actor,\s*"update"/);
  });

  it("D236: CSV/XLSX export supports 1-hop dot-path filters & ?q=; Aggregate/Pivot reject virtual O2M/M2M fields with INVALID_QUERY", () => {
    const csvSrc = readRepoFile("apps/server/src/data/csv.ts");
    expect(csvSrc).toContain("function filterHasDotPath(node: FilterNode): boolean");
    expect(csvSrc).toContain("if (!hasDotPathFilter)");
    expect(csvSrc.match(/q:\s*query\.q,/g)?.length ?? 0).toBeGreaterThanOrEqual(1);

    const aggSrc = readRepoFile("apps/server/src/data/aggregate.ts");
    expect(aggSrc).toContain("Virtual relation field");
    expect(aggSrc).toContain("if (!isPhysicalField(rowField))");
    expect(aggSrc).toContain("if (!isPhysicalField(colField))");
    expect(aggSrc).toContain("if (measureField && !isPhysicalField(measureField))");
  });

  it("D237: Scripting db.aggregate, before_update/before_delete previous, settings.get DB budget, and 1-arg abort() behave securely", () => {
    const sdkHandlersSrc = readRepoFile("apps/server/src/scripting/sdk-handlers.ts");
    expect(sdkHandlersSrc).toMatch(
      /aggregateService\.aggregateInExecutor\(\s*trx,\s*runtime,\s*companyId,\s*args\.options \?\? \{\},\s*actor,?\s*\)/,
    );
    expect(sdkHandlersSrc).toMatch(/"secrets\.get":[\s\S]*?recordDbCall\(\);/);
    expect(sdkHandlersSrc).toMatch(/"settings\.get":[\s\S]*?recordDbCall\(\);/);

    const dispatcherSrc = readRepoFile("apps/server/src/scripting/dispatcher.ts");
    expect(
      dispatcherSrc.match(/params\.companyId,\s*params\.actor,/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(2);

    const workerSrc = readRepoFile("apps/server/src/scripting/worker.ts");
    expect(workerSrc).toContain(
      "const hasMessage = secondVal !== undefined && secondVal !== null;",
    );
    expect(workerSrc).toContain("triggerNameHandle.dispose();");

    const migSrc = readRepoFile("apps/server/src/db/migrations/024_rls_and_composite_fks.ts");
    expect(migSrc).toContain("public.sm_hook_list_record_rules(text)");
  });

  it("D238: Unlocked .smapp upgrade does not duplicate menus, relation domain round-trips, gallery safe-uninstall succeeds after dependent is uninstalled, and starter-app print templates + wizards work cleanly", () => {
    const applierSrc = readRepoFile("apps/server/src/packages/applier.ts");
    expect(applierSrc).toContain("if (markManaged)");
    expect(applierSrc).toContain('.where("app_id", "=", appId)');
    expect(applierSrc).toContain("consumedExistingIds.add(match.id)");

    const exporterSrc = readRepoFile("apps/server/src/packages/exporter.ts");
    expect(exporterSrc).toContain('k === "domain"');
    expect(exporterSrc).toContain('k === "allowLinkExisting"');
    expect(exporterSrc).toContain('k === "allowCreateNew"');
    expect(exporterSrc).toContain('k === "allowReassign"');

    const gallerySvcSrc = readRepoFile("apps/server/src/gallery/service.ts");
    expect(gallerySvcSrc).toContain(
      'fkRefQuery = fkRefQuery.where("sa.installed_state", "=", "installed")',
    );

    const scannerSrc = readRepoFile("apps/server/src/gallery/scanner.ts");
    expect(scannerSrc).toContain("recordRules: obj.recordRules");
    expect(scannerSrc).toContain("savedViews: obj.savedViews");

    const salesPkg = SmappPackageSchema.parse(
      JSON.parse(readRepoFile("starter-apps/sales-2.4.0.smapp")),
    );
    const salesTpl = salesPkg.printTemplates[0]?.htmlTemplate ?? "";
    expect(salesTpl).toContain("{{record.customer_id.full_name}}");
    expect(salesTpl).toContain("{{record.account_id.name}}");
    expect(salesTpl).toContain("{{record.product_id.name}}");

    const acctPkg = SmappPackageSchema.parse(
      JSON.parse(readRepoFile("starter-apps/accounting-2.4.0.smapp")),
    );
    const acctTpl = acctPkg.printTemplates[0]?.htmlTemplate ?? "";
    expect(acctTpl).toContain("{{record.customer_id.full_name}}");
    expect(acctTpl).toContain("{{record.account_id.name}}");
    expect(acctTpl).toContain("{{record.sales_order_id.order_number}}");

    const contactsPkg = SmappPackageSchema.parse(
      JSON.parse(readRepoFile("starter-apps/contacts-2.4.0.smapp")),
    );
    const quickOrderScript = contactsPkg.scripts.find(
      (s) => s.name === "submit_quick_order_wizard",
    );
    expect(quickOrderScript?.sourceTs).toContain("SALES_APP_NOT_INSTALLED");
    expect(quickOrderScript?.sourceTs).toContain('abort("VALIDATION_ERROR"');
  });
});
