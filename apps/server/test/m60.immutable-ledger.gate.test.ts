import type {
  CompanyDto,
  DataRecord,
  RecordReversalStatusResponse,
  ScriptDto,
  SmappPackage,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m60-admin-01";
const VIEWER_TOKEN = "test-only-dev-api-token-m60-viewer-02";
const VIEWER_ID = "60a00001-1111-4111-8111-111111111111";

describe("M60 Immutable Ledger, Reversal Engine, Balance Guard & Fiscal Locks (D296–D303)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let companyAId = "";
  let companyBId = "";
  let appId = "";

  // Mode "always" + softDelete model
  let auditLogModelId = "";

  // Mode "when_posted" + O2M lines + workflow + balanceCheck
  let entryModelId = "";
  let lineModelId = "";
  let reverseScriptId = "";

  const authAdmin = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  const authViewer = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${VIEWER_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  async function grantPermissions(
    modelId: string,
    perms: Array<{
      role: string;
      canRead: boolean;
      canCreate: boolean;
      canUpdate: boolean;
      canDelete: boolean;
    }>,
  ): Promise<void> {
    for (const perm of perms) {
      const res = await app.inject({
        method: "PUT",
        url: "/meta/permissions",
        headers: authAdmin(),
        payload: { ...perm, modelId },
      });
      expect(res.statusCode).toBe(200);
    }
  }

  async function getModelRevision(modelId: string): Promise<number> {
    const res = await app.inject({
      method: "GET",
      url: `/meta/models/${modelId}`,
      headers: authAdmin(),
    });
    expect(res.statusCode).toBe(200);
    return (res.json() as { revision: number }).revision;
  }

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        {
          id: VIEWER_ID,
          roles: ["m60_viewer"],
          token: VIEWER_TOKEN,
        },
      ],
    });
    await app.ready();

    // Companies
    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: authAdmin(),
    });
    expect(companiesRes.statusCode).toBe(200);
    const companies = (companiesRes.json() as { data: CompanyDto[] }).data;
    const main = companies.find((c) => c.code === "MAIN") ?? companies[0];
    expect(main).toBeDefined();
    companyAId = main?.id ?? "";

    const createBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: authAdmin(),
      payload: { name: "Second Ledger Co", code: "SLCO" },
    });
    expect(createBRes.statusCode).toBe(201);
    companyBId = (createBRes.json() as { data: CompanyDto }).data.id;

    // Seed viewer user row so FK on _sys_user_companies is satisfied
    await db
      .insertInto("_sys_users")
      .values({
        id: VIEWER_ID,
        email: "m60-viewer@example.com",
        display_name: "M60 Viewer",
        password_hash: "test-hash-m60",
        is_active: true,
      })
      .onConflict((oc) => oc.column("id").doNothing())
      .execute();

    // Assign viewer to company A
    await db
      .insertInto("_sys_user_companies")
      .values({ user_id: VIEWER_ID, company_id: companyAId, is_default: true })
      .onConflict((oc) => oc.columns(["user_id", "company_id"]).doNothing())
      .execute();

    // App
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: authAdmin(),
      payload: { apiName: "m60_ledger", label: "M60 Ledger" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    // 1. Audit Log model (mode: "always", softDelete: true)
    const auditRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "audit_log",
        label: "Audit Log",
        scope: "company",
        fields: [
          { apiName: "memo", label: "Memo", type: "text", required: true },
          {
            apiName: "amount",
            label: "Amount",
            type: "decimal",
            config: { precision: 18, scale: 2 },
          },
          { apiName: "entry_date", label: "Entry Date", type: "date" },
        ],
      },
    });
    expect(auditRes.statusCode).toBe(201);
    auditLogModelId = (auditRes.json() as { id: string }).id;
    const auditRev = await getModelRevision(auditLogModelId);
    const auditSettingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${auditLogModelId}/settings`,
      headers: authAdmin(),
      payload: {
        baseRevision: auditRev,
        softDelete: true,
        ledgerConfig: {
          enabled: true,
          mode: "always",
          dateField: "entry_date",
          negateFields: ["amount"],
        },
      },
    });
    expect(auditSettingsRes.statusCode).toBe(200);
    await grantPermissions(auditLogModelId, [
      { role: "admin", canRead: true, canCreate: true, canUpdate: true, canDelete: true },
      { role: "m60_viewer", canRead: true, canCreate: false, canUpdate: false, canDelete: false },
    ]);

    // 2. Journal Entry header model
    const entryRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "journal_entry",
        label: "Journal Entry",
        scope: "company",
        fields: [
          { apiName: "ref", label: "Ref", type: "text", required: true },
          { apiName: "entry_date", label: "Entry Date", type: "date", required: true },
          {
            apiName: "total_amount",
            label: "Total Amount",
            type: "decimal",
            config: { precision: 18, scale: 2 },
          },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "posted", label: "Posted" },
              ],
            },
          },
        ],
      },
    });
    expect(entryRes.statusCode).toBe(201);
    entryModelId = (entryRes.json() as { id: string }).id;

    // 3. Journal Line model with relation to journal_entry
    const lineRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "journal_line",
        label: "Journal Line",
        scope: "company",
        fields: [
          { apiName: "account", label: "Account", type: "text", required: true },
          {
            apiName: "debit",
            label: "Debit",
            type: "decimal",
            config: { precision: 18, scale: 2 },
          },
          {
            apiName: "credit",
            label: "Credit",
            type: "decimal",
            config: { precision: 18, scale: 2 },
          },
          {
            apiName: "note_amount",
            label: "Note Amount",
            type: "decimal",
            config: { precision: 18, scale: 2 },
          },
          {
            apiName: "entry",
            label: "Entry",
            type: "many_to_one",
            required: true,
            config: { targetModelId: entryModelId, onDelete: "cascade" },
          },
        ],
      },
    });
    expect(lineRes.statusCode).toBe(201);
    const lineBody = lineRes.json() as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    lineModelId = lineBody.id;
    const inverseEntryFieldId = lineBody.fields.find((f) => f.apiName === "entry")?.id ?? "";
    expect(inverseEntryFieldId).not.toBe("");

    // Add O2M `lines` field on journal_entry via plan/apply
    const entryDetailRes = await app.inject({
      method: "GET",
      url: `/meta/models/${entryModelId}`,
      headers: authAdmin(),
    });
    expect(entryDetailRes.statusCode).toBe(200);
    const entryDetail = entryDetailRes.json() as {
      apiName: string;
      label: string;
      scope: "company" | "shared";
      fields: Array<{
        id: string;
        apiName: string;
        label: string;
        type: string;
        required: boolean;
        unique: boolean;
        config: Record<string, unknown>;
      }>;
    };
    const statusFieldId = entryDetail.fields.find((f) => f.apiName === "status")?.id ?? "";
    expect(statusFieldId).not.toBe("");

    const desiredEntrySpec = {
      apiName: entryDetail.apiName,
      label: entryDetail.label,
      scope: entryDetail.scope,
      fields: [
        ...entryDetail.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "new_lines",
          apiName: "lines",
          label: "Lines",
          type: "one_to_many",
          required: false,
          unique: false,
          config: {
            targetModelId: lineModelId,
            inverseFieldId: inverseEntryFieldId,
          },
        },
      ],
    };

    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${entryModelId}/plan`,
      headers: authAdmin(),
      payload: desiredEntrySpec,
    });
    expect(planRes.statusCode).toBe(200);
    const planHash = (planRes.json() as { planHash: string }).planHash;
    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${entryModelId}/apply`,
      headers: authAdmin(),
      payload: { planHash, desiredSpec: desiredEntrySpec },
    });
    expect(applyRes.statusCode).toBe(200);

    // Configure ledgerConfig on journal_entry
    const entryRev = await getModelRevision(entryModelId);
    const entrySettingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${entryModelId}/settings`,
      headers: authAdmin(),
      payload: {
        baseRevision: entryRev,
        ledgerConfig: {
          enabled: true,
          mode: "when_posted",
          stateField: "status",
          postedStates: ["posted"],
          dateField: "entry_date",
          negateFields: ["total_amount"],
          lineO2mField: "lines",
          lineNegateFields: ["note_amount"],
          lineSwapPairs: [{ fieldA: "debit", fieldB: "credit" }],
          balanceCheck: {
            o2mField: "lines",
            debitField: "debit",
            creditField: "credit",
          },
        },
      },
    });
    expect(entrySettingsRes.statusCode).toBe(200);

    // Workflow on journal_entry.status (draft -> posted)
    const wfRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${entryModelId}/workflow`,
      headers: authAdmin(),
      payload: {
        fieldId: statusFieldId,
        initialState: "draft",
        lockedStates: [],
        transitions: [
          {
            name: "post",
            label: "Post",
            fromStates: ["draft"],
            toState: "posted",
            allowedRoles: [],
          },
        ],
        enabled: true,
      },
    });
    expect(wfRes.statusCode).toBe(200);

    await grantPermissions(entryModelId, [
      { role: "admin", canRead: true, canCreate: true, canUpdate: true, canDelete: true },
      { role: "m60_viewer", canRead: true, canCreate: false, canUpdate: false, canDelete: false },
    ]);
    await grantPermissions(lineModelId, [
      { role: "admin", canRead: true, canCreate: true, canUpdate: true, canDelete: true },
      { role: "m60_viewer", canRead: true, canCreate: false, canUpdate: false, canDelete: false },
    ]);

    // LunarScript action script calling ledger.reverse(...)
    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: authAdmin(),
      payload: {
        appId,
        modelId: entryModelId,
        name: "reverse_entry_script",
        label: "Reverse Entry Script",
        trigger: "action",
        sourceTs: `
          const res = ledger.reverse({
            app: "m60_ledger",
            model: "journal_entry",
            recordId: ctx.record.id,
            reversalDate: "2026-06-10",
            reason: "Via script",
          });
          return { reversalId: res.reversal.id, reversalRecordId: res.reversalRecord.id };
        `,
        enabled: true,
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    reverseScriptId = (scriptRes.json() as ScriptDto).id;

    const actionRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: authAdmin(),
      payload: {
        appId,
        modelId: entryModelId,
        scriptId: reverseScriptId,
        name: "reverse_entry_action",
        label: "Reverse Entry",
        placement: "form",
      },
    });
    expect(actionRes.statusCode).toBe(201);
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D296: mode 'always' allows CREATE and blocks UPDATE, DELETE, and ARCHIVE (409 RECORD_IMMUTABLE)", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/audit_log",
      headers: authAdmin(companyAId),
      payload: { memo: "Initial immutable log", amount: "250.00", entry_date: "2026-05-01" },
    });
    expect(createRes.statusCode).toBe(201);
    const created = (createRes.json() as { data: DataRecord }).data;

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/m60_ledger/audit_log/${created.id}`,
      headers: authAdmin(companyAId),
      payload: { memo: "Tampered" },
    });
    expect(patchRes.statusCode).toBe(409);
    expect((patchRes.json() as { error: { code: string } }).error.code).toBe("RECORD_IMMUTABLE");

    const archiveRes = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/audit_log/${created.id}/archive`,
      headers: authAdmin(companyAId),
    });
    expect(archiveRes.statusCode).toBe(409);
    expect((archiveRes.json() as { error: { code: string } }).error.code).toBe("RECORD_IMMUTABLE");

    const deleteRes = await app.inject({
      method: "DELETE",
      url: `/data/m60_ledger/audit_log/${created.id}`,
      headers: authAdmin(companyAId),
    });
    expect(deleteRes.statusCode).toBe(409);
    expect((deleteRes.json() as { error: { code: string } }).error.code).toBe("RECORD_IMMUTABLE");
  });

  it("D297: mode 'when_posted' allows editing in draft and blocks UPDATE/DELETE once posted", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_entry",
      headers: authAdmin(companyAId),
      payload: {
        ref: "JE-297",
        entry_date: "2026-05-10",
        total_amount: "100.00",
        status: "draft",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const entry = (createRes.json() as { data: DataRecord }).data;

    // Editable in draft
    const editDraftRes = await app.inject({
      method: "PATCH",
      url: `/data/m60_ledger/journal_entry/${entry.id}`,
      headers: authAdmin(companyAId),
      payload: { ref: "JE-297-EDITED" },
    });
    expect(editDraftRes.statusCode).toBe(200);

    // Add balanced lines so we can post
    await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_line",
      headers: authAdmin(companyAId),
      payload: { account: "Cash", debit: "100.00", credit: "0.00", entry: entry.id },
    });
    await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_line",
      headers: authAdmin(companyAId),
      payload: { account: "Sales", debit: "0.00", credit: "100.00", entry: entry.id },
    });

    // Post
    const postRes = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${entry.id}/transitions/post`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(postRes.statusCode).toBe(200);

    // Blocked after posting
    const editPostedRes = await app.inject({
      method: "PATCH",
      url: `/data/m60_ledger/journal_entry/${entry.id}`,
      headers: authAdmin(companyAId),
      payload: { ref: "JE-297-TAMPERED" },
    });
    expect(editPostedRes.statusCode).toBe(409);
    expect((editPostedRes.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_IMMUTABLE",
    );

    const deletePostedRes = await app.inject({
      method: "DELETE",
      url: `/data/m60_ledger/journal_entry/${entry.id}`,
      headers: authAdmin(companyAId),
    });
    expect(deletePostedRes.statusCode).toBe(409);
    expect((deletePostedRes.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_IMMUTABLE",
    );
  });

  it("D298: Double-Entry Balance Guard blocks unbalanced lines (422) and allows exact Decimal balanced lines", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_entry",
      headers: authAdmin(companyAId),
      payload: { ref: "JE-298", entry_date: "2026-05-12", total_amount: "0.30" },
    });
    expect(createRes.statusCode).toBe(201);
    const entry = (createRes.json() as { data: DataRecord }).data;

    // 0.10 + 0.20 debit vs 0.29 credit => unbalanced
    const l1 = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_line",
      headers: authAdmin(companyAId),
      payload: { account: "A", debit: "0.10", credit: "0", entry: entry.id },
    });
    const l2 = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_line",
      headers: authAdmin(companyAId),
      payload: { account: "B", debit: "0.20", credit: "0", entry: entry.id },
    });
    const l3 = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_line",
      headers: authAdmin(companyAId),
      payload: { account: "C", debit: "0", credit: "0.29", entry: entry.id },
    });
    expect(l1.statusCode).toBe(201);
    expect(l2.statusCode).toBe(201);
    expect(l3.statusCode).toBe(201);
    const l3Id = (l3.json() as { data: DataRecord }).data.id;

    const failPost = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${entry.id}/transitions/post`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(failPost.statusCode).toBe(422);
    expect((failPost.json() as { error: { code: string } }).error.code).toBe(
      "UNBALANCED_LEDGER_ENTRY",
    );

    // Fix credit to exact 0.30 (classic IEEE-754 0.1 + 0.2 trap!)
    const fixLine = await app.inject({
      method: "PATCH",
      url: `/data/m60_ledger/journal_line/${l3Id}`,
      headers: authAdmin(companyAId),
      payload: { credit: "0.30" },
    });
    expect(fixLine.statusCode).toBe(200);

    const okPost = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${entry.id}/transitions/post`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(okPost.statusCode).toBe(200);
  });

  it("D299: reverses posted entry with swap + negate, links in _sys_record_reversals, and blocks double-reversal", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_entry",
      headers: authAdmin(companyAId),
      payload: { ref: "JE-299", entry_date: "2026-05-15", total_amount: "500.25" },
    });
    expect(createRes.statusCode).toBe(201);
    const entry = (createRes.json() as { data: DataRecord }).data;

    await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_line",
      headers: authAdmin(companyAId),
      payload: {
        account: "Cash",
        debit: "500.25",
        credit: "0",
        note_amount: "10.50",
        entry: entry.id,
      },
    });
    await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_line",
      headers: authAdmin(companyAId),
      payload: {
        account: "Revenue",
        debit: "0",
        credit: "500.25",
        note_amount: "-10.50",
        entry: entry.id,
      },
    });

    const postRes = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${entry.id}/transitions/post`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(postRes.statusCode).toBe(200);

    // Reverse
    const revRes = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${entry.id}/reverse`,
      headers: authAdmin(companyAId),
      payload: { reversalDate: "2026-05-20", reason: "Customer cancelled" },
    });
    expect(revRes.statusCode).toBe(201);
    const revBody = revRes.json() as {
      reversalRecord: DataRecord;
      reversal: { id: string; originalRecordId: string; reversalRecordId: string; reason: string };
    };
    expect(String(revBody.reversalRecord.total_amount)).toBe("-500.25");
    expect(revBody.reversalRecord.entry_date).toBe("2026-05-20");
    expect(revBody.reversal.originalRecordId).toBe(entry.id);
    expect(revBody.reversal.reversalRecordId).toBe(revBody.reversalRecord.id);

    // Verify swapped & negated child lines
    const linesRes = await app.inject({
      method: "GET",
      url: `/data/m60_ledger/journal_line?filter=${encodeURIComponent(
        JSON.stringify({ field: "entry", op: "eq", value: revBody.reversalRecord.id }),
      )}`,
      headers: authAdmin(companyAId),
    });
    expect(linesRes.statusCode).toBe(200);
    const revLines = (linesRes.json() as { data: DataRecord[] }).data;
    expect(revLines).toHaveLength(2);
    const cashLine = revLines.find((l) => l.account === "Cash");
    expect(Number(cashLine?.debit)).toBe(0);
    expect(Number(cashLine?.credit)).toBe(500.25);
    expect(Number(cashLine?.note_amount)).toBe(-10.5);

    // Double reversal blocked
    const dupRes = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${entry.id}/reverse`,
      headers: authAdmin(companyAId),
      payload: { reversalDate: "2026-05-21" },
    });
    expect(dupRes.statusCode).toBe(409);
    expect((dupRes.json() as { error: { code: string } }).error.code).toBe("ALREADY_REVERSED");
  });

  it("D301: GET /data/:app/:model/:id/reversal returns reversedBy/reversalOf and enforces cross-company isolation (404)", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_entry",
      headers: authAdmin(companyAId),
      payload: { ref: "JE-301", entry_date: "2026-05-16", total_amount: "120.00" },
    });
    expect(createRes.statusCode).toBe(201);
    const entry = (createRes.json() as { data: DataRecord }).data;

    await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_line",
      headers: authAdmin(companyAId),
      payload: { account: "Cash", debit: "120.00", credit: "0", entry: entry.id },
    });
    await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_line",
      headers: authAdmin(companyAId),
      payload: { account: "Sales", debit: "0", credit: "120.00", entry: entry.id },
    });

    const postRes = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${entry.id}/transitions/post`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(postRes.statusCode).toBe(200);

    const revRes = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${entry.id}/reverse`,
      headers: authAdmin(companyAId),
      payload: { reversalDate: "2026-05-22", reason: "Status link test" },
    });
    expect(revRes.statusCode).toBe(201);
    const revBody = revRes.json() as {
      reversalRecord: DataRecord;
    };

    const origStatusRes = await app.inject({
      method: "GET",
      url: `/data/m60_ledger/journal_entry/${entry.id}/reversal`,
      headers: authAdmin(companyAId),
    });
    expect(origStatusRes.statusCode).toBe(200);
    const origStatus = origStatusRes.json() as RecordReversalStatusResponse;
    expect(origStatus.isImmutable).toBe(true);
    expect(origStatus.reversedBy?.reversalRecordId).toBe(revBody.reversalRecord.id);
    expect(origStatus.reversalOf).toBeNull();

    const revStatusRes = await app.inject({
      method: "GET",
      url: `/data/m60_ledger/journal_entry/${revBody.reversalRecord.id}/reversal`,
      headers: authAdmin(companyAId),
    });
    expect(revStatusRes.statusCode).toBe(200);
    const revStatus = revStatusRes.json() as RecordReversalStatusResponse;
    expect(revStatus.reversalOf?.originalRecordId).toBe(entry.id);
    expect(revStatus.reversedBy).toBeNull();

    // Cross-company isolation => 404
    const crossCompanyRes = await app.inject({
      method: "GET",
      url: `/data/m60_ledger/journal_entry/${entry.id}/reversal`,
      headers: authAdmin(companyBId),
    });
    expect(crossCompanyRes.statusCode).toBe(404);
  });

  it("D300: company fiscalLockDate blocks create/edit/post/reverse on or before lock date", async () => {
    const lockRes = await app.inject({
      method: "PATCH",
      url: `/admin/companies/${companyAId}`,
      headers: authAdmin(),
      payload: { fiscalLockDate: "2026-03-31" },
    });
    expect(lockRes.statusCode).toBe(200);
    expect((lockRes.json() as { data: CompanyDto }).data.fiscalLockDate).toBe("2026-03-31");

    // Create blocked on/before lock date
    const createBlocked = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_entry",
      headers: authAdmin(companyAId),
      payload: { ref: "JE-LOCKED", entry_date: "2026-03-31", total_amount: "50.00" },
    });
    expect(createBlocked.statusCode).toBe(409);
    expect((createBlocked.json() as { error: { code: string } }).error.code).toBe(
      "FISCAL_PERIOD_LOCKED",
    );

    // Create allowed after lock date
    const createOk = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_entry",
      headers: authAdmin(companyAId),
      payload: { ref: "JE-OPEN", entry_date: "2026-04-01", total_amount: "50.00" },
    });
    expect(createOk.statusCode).toBe(201);
    const openId = (createOk.json() as { data: DataRecord }).data.id;

    // Moving date into locked period blocked
    const moveBlocked = await app.inject({
      method: "PATCH",
      url: `/data/m60_ledger/journal_entry/${openId}`,
      headers: authAdmin(companyAId),
      payload: { entry_date: "2026-03-15" },
    });
    expect(moveBlocked.statusCode).toBe(409);
    expect((moveBlocked.json() as { error: { code: string } }).error.code).toBe(
      "FISCAL_PERIOD_LOCKED",
    );

    // Post and try reversing into locked period
    await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${openId}/transitions/post`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    const revBlocked = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${openId}/reverse`,
      headers: authAdmin(companyAId),
      payload: { reversalDate: "2026-03-20" },
    });
    expect(revBlocked.statusCode).toBe(409);
    expect((revBlocked.json() as { error: { code: string } }).error.code).toBe(
      "FISCAL_PERIOD_LOCKED",
    );

    // Reverse after lock date succeeds
    const revOk = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${openId}/reverse`,
      headers: authAdmin(companyAId),
      payload: { reversalDate: "2026-04-15" },
    });
    expect(revOk.statusCode).toBe(201);
  });

  it("D302: LunarScript ledger.reverse() works in action script and is blocked in dry-run", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/journal_entry",
      headers: authAdmin(companyAId),
      payload: { ref: "JE-302", entry_date: "2026-06-01", total_amount: "75.00" },
    });
    expect(createRes.statusCode).toBe(201);
    const entryId = (createRes.json() as { data: DataRecord }).data.id;

    const postRes = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${entryId}/transitions/post`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(postRes.statusCode).toBe(200);

    // Dry-run blocked
    const dryRunRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${reverseScriptId}/test`,
      headers: authAdmin(companyAId),
      payload: {
        record: { id: entryId },
        companyId: companyAId,
      },
    });
    expect(dryRunRes.statusCode).toBe(200);
    const dryRunBody = dryRunRes.json() as { status: string; errorMessage?: string };
    expect(dryRunBody.status).toBe("error");
    expect(dryRunBody.errorMessage ?? "").toContain("DRY_RUN_BLOCKED");

    // Real execution via action endpoint
    const runRes = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/journal_entry/${entryId}/actions/reverse_entry_action`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(runRes.statusCode, runRes.body).toBe(200);
    const runBody = runRes.json() as { result?: { reversalRecordId?: string } };
    expect(typeof runBody.result?.reversalRecordId).toBe("string");
  });

  it("D303: .smapp export preserves settings.ledgerConfig and viewer without create permission gets 403 on /reverse", async () => {
    const exportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/export`,
      headers: authAdmin(),
      payload: {},
    });
    expect(exportRes.statusCode).toBe(200);
    const pkg = (exportRes.json() as { package: SmappPackage }).package;
    const exportedEntry = pkg.models.find((m) => m.apiName === "journal_entry");
    expect(exportedEntry?.settings?.ledgerConfig).toBeDefined();
    expect(exportedEntry?.settings?.ledgerConfig?.enabled).toBe(true);
    expect(exportedEntry?.settings?.ledgerConfig?.mode).toBe("when_posted");
    expect(exportedEntry?.settings?.ledgerConfig?.lineSwapPairs).toEqual([
      { fieldA: "debit", fieldB: "credit" },
    ]);

    // Viewer lacks create permission -> 403 on /reverse
    const createRes = await app.inject({
      method: "POST",
      url: "/data/m60_ledger/audit_log",
      headers: authAdmin(companyAId),
      payload: { memo: "Viewer cannot reverse", amount: "10.00", entry_date: "2026-06-05" },
    });
    expect(createRes.statusCode).toBe(201);
    const auditId = (createRes.json() as { data: DataRecord }).data.id;

    const viewerRevRes = await app.inject({
      method: "POST",
      url: `/data/m60_ledger/audit_log/${auditId}/reverse`,
      headers: authViewer(companyAId),
      payload: { reversalDate: "2026-06-06" },
    });
    expect(viewerRevRes.statusCode).toBe(403);
  });
});
