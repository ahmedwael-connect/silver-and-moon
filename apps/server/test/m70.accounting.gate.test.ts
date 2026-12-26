import {
  ActionExecuteResponseSchema,
  DryRunScriptResultSchema,
  SmappPackageSchema,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { compileCustomViewTs } from "../src/custom-views/compiler.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { getStarterAppPackage } from "../src/packages/starter-apps.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const APP_ORIGIN = "http://localhost:5173";

const ORIGINAL_MODELS = ["gl_account", "journal_entry", "journal_line", "invoice", "payment"];
const NEW_MODELS = [
  "journal",
  "tax_group",
  "tax",
  "fiscal_position",
  "fiscal_position_tax_map",
  "fiscal_position_account_map",
  "payment_term",
  "payment_term_line",
  "invoice_line",
  "bank_statement",
  "bank_statement_line",
  "reconciliation_model",
];
const ORIGINAL_SCRIPTS = [
  "invoice_before_create",
  "invoice_before_update",
  "invoice_field_change",
  "journal_entry_before_create",
  "open_record_payment_wizard",
  "payment_before_create",
  "post_journal_entry",
  "submit_record_payment_wizard",
  "post_invoice_v4",
];

describe("M70 Starter Apps: Accounting Core & Bank Reconciliation Gate (D356–D361)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;
  let accountingAppId: string;
  let productsAppId: string;
  let contactsAppId: string;
  let legacyContactId: string;
  let partnerId: string;
  let createdInvoiceId: string;

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m70@example.com",
      displayName: "Admin M70",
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
      payload: { email: "admin-m70@example.com", password: "Password123!" },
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

  it("D356: accounting installs cleanly after contacts + products + sales, preserving original models/scripts and registering all 12 new models and cross-app extensions", async () => {
    const contactsPkg = SmappPackageSchema.parse(getStarterAppPackage("contacts"));
    const productsPkg = SmappPackageSchema.parse(getStarterAppPackage("products"));
    const salesPkg = SmappPackageSchema.parse(getStarterAppPackage("sales"));
    const accountingPkg = SmappPackageSchema.parse(getStarterAppPackage("accounting"));

    const contactsInstall = await applyAppPackage(db, {
      package: contactsPkg,
      applyPermissions: true,
    });
    contactsAppId = contactsInstall.install.appId;

    const productsInstall = await applyAppPackage(db, {
      package: productsPkg,
      applyPermissions: true,
    });
    productsAppId = productsInstall.install.appId;

    await applyAppPackage(db, {
      package: salesPkg,
      applyPermissions: true,
    });

    const accountingInstall = await applyAppPackage(db, {
      package: accountingPkg,
      applyPermissions: true,
    });
    expect(accountingInstall.install.appApiName).toBe("accounting");
    accountingAppId = accountingInstall.install.appId;

    // Verify all 5 original models and all 12 new models exist
    const modelRows = await db
      .selectFrom("_sys_models")
      .select(["api_name"])
      .where("app_id", "=", accountingAppId)
      .execute();
    const modelNames = new Set(modelRows.map((m) => m.api_name));
    for (const name of [...ORIGINAL_MODELS, ...NEW_MODELS]) {
      expect(modelNames.has(name), `missing accounting model ${name}`).toBe(true);
    }

    // Verify all 9 original scripts and all 3 new scripts exist
    const scriptRows = await db
      .selectFrom("_sys_scripts")
      .select(["name"])
      .where("app_id", "=", accountingAppId)
      .execute();
    const scriptNames = new Set(scriptRows.map((s) => s.name));
    for (const name of [
      ...ORIGINAL_SCRIPTS,
      "accounting_tax_lib",
      "initialize_accounting",
      "reconcile_statement_line",
    ]) {
      expect(scriptNames.has(name), `missing accounting script ${name}`).toBe(true);
    }

    // Verify cross-app extensions on products.product_category
    const prodCatModel = await db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("app_id", "=", productsAppId)
      .where("api_name", "=", "product_category")
      .executeTakeFirstOrThrow();
    const prodCatFields = await db
      .selectFrom("_sys_fields")
      .select(["api_name"])
      .where("model_id", "=", prodCatModel.id)
      .execute();
    const prodCatFieldNames = new Set(prodCatFields.map((f) => f.api_name));
    for (const extField of [
      "income_account_id",
      "expense_account_id",
      "stock_valuation_account_id",
      "stock_input_account_id",
      "stock_output_account_id",
    ]) {
      expect(
        prodCatFieldNames.has(extField),
        `missing products.product_category extension field ${extField}`,
      ).toBe(true);
    }

    // Verify cross-app extensions on contacts.partner
    const partnerModel = await db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("app_id", "=", contactsAppId)
      .where("api_name", "=", "partner")
      .executeTakeFirstOrThrow();
    const partnerFields = await db
      .selectFrom("_sys_fields")
      .select(["api_name"])
      .where("model_id", "=", partnerModel.id)
      .execute();
    const partnerFieldNames = new Set(partnerFields.map((f) => f.api_name));
    for (const extField of [
      "property_account_receivable_id",
      "property_account_payable_id",
      "property_payment_term_id",
      "property_fiscal_position_id",
    ]) {
      expect(
        partnerFieldNames.has(extField),
        `missing contacts.partner extension field ${extField}`,
      ).toBe(true);
    }
  }, 60_000);

  it("D357: initialize_accounting seeds hierarchical COA tree, 5 journals, tax groups/taxes, payment terms, fiscal position, and reconciliation model idempotently across presets (eg_vat, ifrs, us_gaap)", async () => {
    const egFirstRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account/actions/initialize_accounting",
      headers: dataHeaders(),
      payload: { payload: { preset: "eg_vat" } },
    });
    expect(egFirstRes.statusCode, egFirstRes.body).toBe(200);
    const egFirst = ActionExecuteResponseSchema.parse(egFirstRes.json());
    expect(egFirst.result).toMatchObject({
      preset: "eg_vat",
      accountsCreated: 26,
      journalsCreated: 5,
      taxesCreated: 3,
      termsCreated: 4,
    });

    // Re-running same preset is strictly idempotent
    const egSecondRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account/actions/initialize_accounting",
      headers: dataHeaders(),
      payload: { payload: { preset: "eg_vat" } },
    });
    expect(egSecondRes.statusCode, egSecondRes.body).toBe(200);
    const egSecond = ActionExecuteResponseSchema.parse(egSecondRes.json());
    expect(egSecond.result).toMatchObject({
      preset: "eg_vat",
      accountsCreated: 0,
      journalsCreated: 0,
      taxesCreated: 0,
      termsCreated: 0,
    });

    // Switching presets seeds only preset-specific taxes without duplicating COA/journals/terms
    const ifrsRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account/actions/initialize_accounting",
      headers: dataHeaders(),
      payload: { payload: { preset: "ifrs" } },
    });
    expect(ifrsRes.statusCode, ifrsRes.body).toBe(200);
    const ifrsParsed = ActionExecuteResponseSchema.parse(ifrsRes.json());
    expect(ifrsParsed.result).toMatchObject({
      preset: "ifrs",
      accountsCreated: 0,
      journalsCreated: 0,
      taxesCreated: 3,
      termsCreated: 0,
    });

    const usRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account/actions/initialize_accounting",
      headers: dataHeaders(),
      payload: { payload: { preset: "us_gaap" } },
    });
    expect(usRes.statusCode, usRes.body).toBe(200);
    const usParsed = ActionExecuteResponseSchema.parse(usRes.json());
    expect(usParsed.result).toMatchObject({
      preset: "us_gaap",
      accountsCreated: 0,
      journalsCreated: 0,
      taxesCreated: 3,
      termsCreated: 0,
    });

    const accountsRes = await app.inject({
      method: "GET",
      url: "/data/accounting/gl_account?limit=100",
      headers: dataHeaders(),
    });
    expect(accountsRes.statusCode, accountsRes.body).toBe(200);
    const accounts = (
      accountsRes.json() as {
        data: Array<{ id: string; code: string; parent_account_id: string | null }>;
      }
    ).data;
    expect(accounts).toHaveLength(26);
    const assetsRoot = accounts.find((a) => a.code === "1000");
    const currentAssets = accounts.find((a) => a.code === "1100");
    expect(assetsRoot?.parent_account_id).toBeNull();
    expect(currentAssets?.parent_account_id).toBe(assetsRoot?.id);

    const journalsRes = await app.inject({
      method: "GET",
      url: "/data/accounting/journal",
      headers: dataHeaders(),
    });
    expect(journalsRes.statusCode, journalsRes.body).toBe(200);
    expect((journalsRes.json() as { data: unknown[] }).data).toHaveLength(5);

    const taxGroupsRes = await app.inject({
      method: "GET",
      url: "/data/accounting/tax_group",
      headers: dataHeaders(),
    });
    expect(taxGroupsRes.statusCode, taxGroupsRes.body).toBe(200);
    expect((taxGroupsRes.json() as { data: unknown[] }).data).toHaveLength(3);

    const taxesRes = await app.inject({
      method: "GET",
      url: "/data/accounting/tax",
      headers: dataHeaders(),
    });
    expect(taxesRes.statusCode, taxesRes.body).toBe(200);
    expect((taxesRes.json() as { data: unknown[] }).data).toHaveLength(9);

    const termsRes = await app.inject({
      method: "GET",
      url: "/data/accounting/payment_term",
      headers: dataHeaders(),
    });
    expect(termsRes.statusCode, termsRes.body).toBe(200);
    expect((termsRes.json() as { data: unknown[] }).data).toHaveLength(4);

    const fpRes = await app.inject({
      method: "GET",
      url: "/data/accounting/fiscal_position",
      headers: dataHeaders(),
    });
    expect(fpRes.statusCode, fpRes.body).toBe(200);
    expect((fpRes.json() as { data: unknown[] }).data).toHaveLength(1);

    const reconRes = await app.inject({
      method: "GET",
      url: "/data/accounting/reconciliation_model",
      headers: dataHeaders(),
    });
    expect(reconRes.statusCode, reconRes.body).toBe(200);
    expect((reconRes.json() as { data: unknown[] }).data).toHaveLength(1);
  }, 30_000);

  it("D358: accounting_tax_lib computes exclusive/inclusive percent and fixed taxes with BigInt cents math and remaps taxes via fiscal position", async () => {
    const createProbeRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        appId: accountingAppId,
        name: "m70_tax_probe",
        label: "M70 Tax Probe",
        trigger: "action",
        sourceTs: [
          'import { computeTaxAmounts, mapTaxForFiscalPosition } from "lib:accounting_tax_lib";',
          'const exclPct = computeTaxAmounts("100.00", "2", "10", { amount_type: "percent", amount: "14", price_include: false });',
          'const inclPct = computeTaxAmounts("114.00", "1", "0", { amount_type: "percent", amount: "14", price_include: true });',
          'const exclFixed = computeTaxAmounts("50.00", "3", "0", { amount_type: "fixed", amount: "2.50", price_include: false });',
          'const inclFixed = computeTaxAmounts("50.00", "2", "0", { amount_type: "fixed", amount: "5.00", price_include: true });',
          'const mapped = mapTaxForFiscalPosition("tax_vat_14", [{ tax_src_id: "tax_vat_14", tax_dest_id: "tax_export_0" }]);',
          'const removed = mapTaxForFiscalPosition("tax_vat_14", [{ tax_src_id: "tax_vat_14", tax_dest_id: null }]);',
          'const unchanged = mapTaxForFiscalPosition("tax_other", [{ tax_src_id: "tax_vat_14", tax_dest_id: "tax_export_0" }]);',
          "return { exclPct, inclPct, exclFixed, inclFixed, mapped, removed, unchanged };",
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
    expect(dryRun.status, JSON.stringify(dryRun)).toBe("ok");
    expect(dryRun.result).toEqual({
      exclPct: { base: "180.00", tax: "25.20", total: "205.20" },
      inclPct: { base: "100.00", tax: "14.00", total: "114.00" },
      exclFixed: { base: "150.00", tax: "7.50", total: "157.50" },
      inclFixed: { base: "90.00", tax: "10.00", total: "100.00" },
      mapped: "tax_export_0",
      removed: null,
      unchanged: "tax_other",
    });
  }, 30_000);

  it("D359: invoice with invoice_line items, taxes, payment terms, and fiscal position creates properly", async () => {
    const contactRes = await app.inject({
      method: "POST",
      url: "/data/contacts/contact",
      headers: dataHeaders(),
      payload: { full_name: "Nile Trading Contact", email: "nile@example.com" },
    });
    expect(contactRes.statusCode, contactRes.body).toBe(201);
    legacyContactId = (contactRes.json() as { data: { id: string } }).data.id;

    const partnerRes = await app.inject({
      method: "POST",
      url: "/data/contacts/partner",
      headers: dataHeaders(),
      payload: { company_type: "company", name: "Nile Trading LLC", is_customer: true },
    });
    expect(partnerRes.statusCode, partnerRes.body).toBe(201);
    partnerId = (partnerRes.json() as { data: { id: string } }).data.id;

    const journalsRes = await app.inject({
      method: "GET",
      url: "/data/accounting/journal",
      headers: dataHeaders(),
    });
    const salesJournal = (
      journalsRes.json() as { data: Array<{ id: string; code: string }> }
    ).data.find((j) => j.code === "SAL");
    expect(salesJournal).toBeDefined();

    const termsRes = await app.inject({
      method: "GET",
      url: "/data/accounting/payment_term",
      headers: dataHeaders(),
    });
    const net30 = (termsRes.json() as { data: Array<{ id: string; name: string }> }).data.find(
      (t) => t.name === "Net 30",
    );
    expect(net30).toBeDefined();

    const fpRes = await app.inject({
      method: "GET",
      url: "/data/accounting/fiscal_position",
      headers: dataHeaders(),
    });
    const fp = (fpRes.json() as { data: Array<{ id: string }> }).data[0];
    expect(fp).toBeDefined();

    const taxesRes = await app.inject({
      method: "GET",
      url: "/data/accounting/tax",
      headers: dataHeaders(),
    });
    const vat14 = (taxesRes.json() as { data: Array<{ id: string; name: string }> }).data.find(
      (t) => t.name === "VAT 14% (Sales)",
    );
    expect(vat14).toBeDefined();

    const invoiceRes = await app.inject({
      method: "POST",
      url: "/data/accounting/invoice",
      headers: dataHeaders(),
      payload: {
        customer_id: legacyContactId,
        partner_id: partnerId,
        journal_id: salesJournal?.id,
        payment_term_id: net30?.id,
        fiscal_position_id: fp?.id,
        invoice_type: "out_invoice",
        invoice_date: "2026-12-26",
        due_date: "2027-01-25",
        status: "draft",
        subtotal: "1000.00",
        tax_rate: "14.00",
      },
    });
    expect(invoiceRes.statusCode, invoiceRes.body).toBe(201);
    const invoice = (
      invoiceRes.json() as {
        data: {
          id: string;
          invoice_number: string;
          tax_amount: string;
          total: string;
          balance_due: string;
          payment_term_id: string | null;
          fiscal_position_id: string | null;
        };
      }
    ).data;
    createdInvoiceId = invoice.id;
    expect(invoice.invoice_number).toMatch(/^INV-\d{4}-\d{4}$/);
    expect(invoice.tax_amount).toBe("140.00");
    expect(invoice.total).toBe("1140.00");
    expect(invoice.balance_due).toBe("1140.00");
    expect(invoice.payment_term_id).toBe(net30?.id);
    expect(invoice.fiscal_position_id).toBe(fp?.id);

    const lineRes = await app.inject({
      method: "POST",
      url: "/data/accounting/invoice_line",
      headers: dataHeaders(),
      payload: {
        invoice_id: createdInvoiceId,
        description: "ERP Implementation Consulting",
        quantity: "2.0000",
        unit_price: "500.00",
        discount_pct: "0.00",
        tax_id: vat14?.id,
        subtotal: "1000.00",
      },
    });
    expect(lineRes.statusCode, lineRes.body).toBe(201);
    const line = (lineRes.json() as { data: { invoice_id: string; tax_id: string | null } }).data;
    expect(line.invoice_id).toBe(createdInvoiceId);
    expect(line.tax_id).toBe(vat14?.id);
  }, 30_000);

  it("D360: reconcile_statement_line creates a balanced journal_entry + 2 journal_lines, marks is_reconciled true, and is idempotent on re-run", async () => {
    const journalsRes = await app.inject({
      method: "GET",
      url: "/data/accounting/journal",
      headers: dataHeaders(),
    });
    const bankJournal = (
      journalsRes.json() as { data: Array<{ id: string; code: string }> }
    ).data.find((j) => j.code === "BNK");
    expect(bankJournal).toBeDefined();

    const stmtRes = await app.inject({
      method: "POST",
      url: "/data/accounting/bank_statement",
      headers: dataHeaders(),
      payload: {
        name: "BNK/2026/12",
        journal_id: bankJournal?.id,
        date: "2026-12-26",
        balance_start: "0.00",
        balance_end_real: "1140.00",
        state: "open",
      },
    });
    expect(stmtRes.statusCode, stmtRes.body).toBe(201);
    const stmtId = (stmtRes.json() as { data: { id: string } }).data.id;

    const lineRes = await app.inject({
      method: "POST",
      url: "/data/accounting/bank_statement_line",
      headers: dataHeaders(),
      payload: {
        statement_id: stmtId,
        date: "2026-12-26",
        payment_ref: "WIRE-NILE-1140",
        partner_id: partnerId,
        amount: "1140.00",
      },
    });
    expect(lineRes.statusCode, lineRes.body).toBe(201);
    const stmtLineId = (lineRes.json() as { data: { id: string } }).data.id;

    // First reconciliation creates balanced journal entry + 2 journal lines
    const recon1Res = await app.inject({
      method: "POST",
      url: `/data/accounting/bank_statement_line/${stmtLineId}/actions/reconcile_statement_line`,
      headers: dataHeaders(),
      payload: { payload: { invoiceId: createdInvoiceId } },
    });
    expect(recon1Res.statusCode, recon1Res.body).toBe(200);
    const recon1 = ActionExecuteResponseSchema.parse(recon1Res.json());
    const recon1Result = recon1.result as {
      reconciled: boolean;
      journalEntryId: string;
    };
    expect(recon1Result.reconciled).toBe(true);
    expect(recon1Result.journalEntryId.length).toBeGreaterThan(0);

    // Check statement line updated
    const updatedLineRes = await app.inject({
      method: "GET",
      url: `/data/accounting/bank_statement_line/${stmtLineId}`,
      headers: dataHeaders(),
    });
    expect(updatedLineRes.statusCode, updatedLineRes.body).toBe(200);
    const updatedLine = (
      updatedLineRes.json() as {
        data: { is_reconciled: boolean; matched_journal_entry_id: string | null };
      }
    ).data;
    expect(updatedLine.is_reconciled).toBe(true);
    expect(updatedLine.matched_journal_entry_id).toBe(recon1Result.journalEntryId);

    // Check balanced journal entry + 2 journal lines
    const jeRes = await app.inject({
      method: "GET",
      url: `/data/accounting/journal_entry/${recon1Result.journalEntryId}`,
      headers: dataHeaders(),
    });
    expect(jeRes.statusCode, jeRes.body).toBe(200);
    const je = (
      jeRes.json() as {
        data: { status: string; total_debit: string; total_credit: string };
      }
    ).data;
    expect(je.status).toBe("posted");
    expect(je.total_debit).toBe("1140.00");
    expect(je.total_credit).toBe("1140.00");

    const jeLinesRes = await app.inject({
      method: "GET",
      url: "/data/accounting/journal_line?limit=50",
      headers: dataHeaders(),
    });
    expect(jeLinesRes.statusCode, jeLinesRes.body).toBe(200);
    const jeLines = (
      jeLinesRes.json() as {
        data: Array<{ entry_id: string; debit: string; credit: string }>;
      }
    ).data.filter((l) => l.entry_id === recon1Result.journalEntryId);
    expect(jeLines).toHaveLength(2);
    expect(jeLines.map((l) => `${l.debit}/${l.credit}`).sort()).toEqual([
      "0.00/1140.00",
      "1140.00/0.00",
    ]);

    // Re-running reconciliation is blocked once visibilityExpr hides the action (403 PERMISSION_DENIED)
    // or returns ALREADY_RECONCILED if invoked directly.
    const recon2Res = await app.inject({
      method: "POST",
      url: `/data/accounting/bank_statement_line/${stmtLineId}/actions/reconcile_statement_line`,
      headers: dataHeaders(),
      payload: { payload: { invoiceId: createdInvoiceId } },
    });
    expect(recon2Res.statusCode, recon2Res.body).toBe(403);
    const recon2Err = recon2Res.json() as { error: { code: string } };
    expect(["PERMISSION_DENIED", "ALREADY_RECONCILED"]).toContain(recon2Err.error.code);
  }, 30_000);

  it("D361: coa_tree (model_view on gl_account) and bank_reconciliation (page) compile cleanly with sm.ui.h and zero dangerouslySetInnerHTML", async () => {
    const customViewRows = await db
      .selectFrom("_sys_custom_views")
      .select(["api_name", "mount_mode", "target_model_api_name", "source_ts", "compiled_js"])
      .where("app_id", "=", accountingAppId)
      .execute();

    const byName = new Map(customViewRows.map((row) => [row.api_name, row]));
    const coaTree = byName.get("coa_tree");
    const bankRecon = byName.get("bank_reconciliation");

    expect(coaTree).toBeDefined();
    expect(coaTree?.mount_mode).toBe("model_view");
    expect(coaTree?.target_model_api_name).toBe("gl_account");

    expect(bankRecon).toBeDefined();
    expect(bankRecon?.mount_mode).toBe("page");
    expect(bankRecon?.target_model_api_name).toBeNull();

    for (const view of [coaTree, bankRecon]) {
      const compiled = await compileCustomViewTs(view?.source_ts ?? "");
      expect(compiled).toContain("sm.ui.h");
      expect(view?.source_ts ?? "").not.toContain("dangerouslySetInnerHTML");
      expect(compiled).not.toContain("dangerouslySetInnerHTML");
      expect(view?.compiled_js ?? "").toContain("sm.ui.h");
    }
  }, 30_000);
});
