import type {
  CompanyDto,
  DataRecord,
  DocConversionDto,
  DocConversionPreviewResponse,
  ExecuteDocConversionResponse,
  RecordDocLinksResponse,
  ScriptDto,
  SmappPackage,
} from "@erp/shared";
import { computeLineRemainingQty } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m61-admin-01";
const READER_TOKEN = "test-only-dev-api-token-m61-reader-02";
const READER_ID = "61a00001-1111-4111-8111-111111111111";

describe("M61 Document-to-Document Flow & Traceability (D304–D311)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let companyAId = "";
  let companyBId = "";
  let appId = "";

  let quoteModelId = "";
  let quoteLineModelId = "";
  let orderModelId = "";
  let orderLineModelId = "";
  let invoiceModelId = "";

  let quoteToOrderId = "";
  let convertScriptId = "";

  const authAdmin = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  const authReader = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${READER_TOKEN}`,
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

  async function createQuoteWithLine(
    companyId: string,
    state: string,
    customerName: string,
    productName: string,
    qty: string,
  ): Promise<{ quote: DataRecord; quoteLine: DataRecord }> {
    const qRes = await app.inject({
      method: "POST",
      url: "/data/sales/quote",
      headers: authAdmin(companyId),
      payload: { customer: customerName, state },
    });
    expect(qRes.statusCode).toBe(201);
    const quote = (qRes.json() as { data: DataRecord }).data;

    const lRes = await app.inject({
      method: "POST",
      url: "/data/sales/quote_line",
      headers: authAdmin(companyId),
      payload: { quote_id: quote.id, product: productName, qty },
    });
    expect(lRes.statusCode).toBe(201);
    const quoteLine = (lRes.json() as { data: DataRecord }).data;
    return { quote, quoteLine };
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
          id: READER_ID,
          roles: ["m61_reader"],
          token: READER_TOKEN,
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
    if (!main) throw new Error("Expected at least one company");
    companyAId = main.id;

    const coBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: authAdmin(),
      payload: { code: "M61B", name: "M61 Company B" },
    });
    expect(coBRes.statusCode).toBe(201);
    companyBId = (coBRes.json() as { data: CompanyDto }).data.id;

    const patchCoBRes = await app.inject({
      method: "PATCH",
      url: `/admin/companies/${companyBId}`,
      headers: authAdmin(),
      payload: { baseCurrencyCode: "USD" },
    });
    expect(patchCoBRes.statusCode).toBe(200);

    // Create sales app
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: authAdmin(),
      payload: { apiName: "sales", label: "Sales" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    // Create models with fields inline (quote, quote_line, order, order_line, invoice)
    const makeModel = async (
      apiName: string,
      label: string,
      fields: Array<Record<string, unknown>>,
    ): Promise<{ id: string; fields: Array<{ id: string; apiName: string }> }> => {
      const res = await app.inject({
        method: "POST",
        url: `/meta/apps/${appId}/models`,
        headers: authAdmin(),
        payload: { apiName, label, scope: "company", fields },
      });
      expect(res.statusCode).toBe(201);
      return res.json() as { id: string; fields: Array<{ id: string; apiName: string }> };
    };

    const addO2mField = async (
      modelId: string,
      targetModelId: string,
      inverseFieldId: string,
    ): Promise<void> => {
      const detailRes = await app.inject({
        method: "GET",
        url: `/meta/models/${modelId}`,
        headers: authAdmin(),
      });
      expect(detailRes.statusCode).toBe(200);
      const detail = detailRes.json() as {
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
      const desiredSpec = {
        apiName: detail.apiName,
        label: detail.label,
        scope: detail.scope,
        fields: [
          ...detail.fields.map((f) => ({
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
            config: { targetModelId, inverseFieldId },
          },
        ],
      };
      const planRes = await app.inject({
        method: "POST",
        url: `/meta/models/${modelId}/plan`,
        headers: authAdmin(),
        payload: desiredSpec,
      });
      expect(planRes.statusCode).toBe(200);
      const planHash = (planRes.json() as { planHash: string }).planHash;
      const applyRes = await app.inject({
        method: "POST",
        url: `/meta/models/${modelId}/apply`,
        headers: authAdmin(),
        payload: { planHash, desiredSpec },
      });
      expect(applyRes.statusCode).toBe(200);
    };

    quoteModelId = (
      await makeModel("quote", "Quote", [
        { apiName: "customer", label: "Customer", type: "text", required: true },
        { apiName: "state", label: "State", type: "text", required: true },
      ])
    ).id;
    const quoteLineModel = await makeModel("quote_line", "Quote Line", [
      {
        apiName: "quote_id",
        label: "Quote",
        type: "many_to_one",
        required: true,
        config: { targetModelId: quoteModelId, onDelete: "cascade" },
      },
      { apiName: "product", label: "Product", type: "text", required: true },
      {
        apiName: "qty",
        label: "Quantity",
        type: "decimal",
        required: true,
        config: { precision: 18, scale: 6 },
      },
    ]);
    quoteLineModelId = quoteLineModel.id;
    const quoteLineFkId = quoteLineModel.fields.find((f) => f.apiName === "quote_id")?.id ?? "";
    expect(quoteLineFkId).toBeTruthy();
    await addO2mField(quoteModelId, quoteLineModelId, quoteLineFkId);

    orderModelId = (
      await makeModel("order", "Order", [
        { apiName: "customer", label: "Customer", type: "text", required: true },
        { apiName: "source_tag", label: "Source Tag", type: "text" },
      ])
    ).id;
    const orderLineModel = await makeModel("order_line", "Order Line", [
      {
        apiName: "order_id",
        label: "Order",
        type: "many_to_one",
        required: true,
        config: { targetModelId: orderModelId, onDelete: "cascade" },
      },
      { apiName: "product", label: "Product", type: "text", required: true },
      {
        apiName: "qty",
        label: "Quantity",
        type: "decimal",
        required: true,
        config: { precision: 18, scale: 6 },
      },
    ]);
    orderLineModelId = orderLineModel.id;
    const orderLineFkId = orderLineModel.fields.find((f) => f.apiName === "order_id")?.id ?? "";
    expect(orderLineFkId).toBeTruthy();
    await addO2mField(orderModelId, orderLineModelId, orderLineFkId);

    invoiceModelId = (
      await makeModel("invoice", "Invoice", [
        { apiName: "customer", label: "Customer", type: "text", required: true },
      ])
    ).id;

    // Permissions: admin full, m61_reader can ONLY read quote (no create on order)
    for (const modelId of [
      quoteModelId,
      quoteLineModelId,
      orderModelId,
      orderLineModelId,
      invoiceModelId,
    ]) {
      await grantPermissions(modelId, [
        { role: "admin", canRead: true, canCreate: true, canUpdate: true, canDelete: true },
        {
          role: "m61_reader",
          canRead: modelId === quoteModelId,
          canCreate: false,
          canUpdate: false,
          canDelete: false,
        },
      ]);
    }
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D304: Migration 043 + Admin CRUD + .smapp round-trip", async () => {
    // Pure exact-Decimal helper sanity check
    expect(computeLineRemainingQty("10.000000", "6.000000")).toEqual({
      remainingQty: "4",
      isFullyConverted: false,
    });
    expect(computeLineRemainingQty("10", "10")).toEqual({
      remainingQty: "0",
      isFullyConverted: true,
    });
    expect(computeLineRemainingQty("10", "12")).toEqual({
      remainingQty: "0",
      isFullyConverted: true,
    });

    // Create conversion rule: quote -> order
    const createRes = await app.inject({
      method: "POST",
      url: "/meta/doc-conversions",
      headers: authAdmin(),
      payload: {
        sourceModelId: quoteModelId,
        targetModelId: orderModelId,
        name: "quote_to_order",
        label: "Convert to Order",
        stateField: "state",
        allowedStates: ["approved"],
        headerMappings: [
          { sourceField: "customer", targetField: "customer" },
          { staticValue: "from_quote", targetField: "source_tag" },
        ],
        lineMapping: {
          sourceO2mField: "lines",
          targetO2mField: "lines",
          sourceQtyField: "qty",
          targetQtyField: "qty",
          fieldMappings: [{ sourceField: "product", targetField: "product" }],
        },
        allowPartial: true,
        allowMultiple: true,
        enabled: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as DocConversionDto;
    quoteToOrderId = created.id;
    expect(created.name).toBe("quote_to_order");
    expect(created.revision).toBe(1);

    // Duplicate name -> 409 DOC_CONVERSION_NAME_TAKEN
    const dupRes = await app.inject({
      method: "POST",
      url: "/meta/doc-conversions",
      headers: authAdmin(),
      payload: {
        sourceModelId: quoteModelId,
        targetModelId: orderModelId,
        name: "quote_to_order",
        label: "Dup",
      },
    });
    expect(dupRes.statusCode).toBe(409);

    // List & Update with revision check
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/doc-conversions?appId=${appId}`,
      headers: authAdmin(),
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as { items: DocConversionDto[] }).items).toHaveLength(1);

    const stalePatch = await app.inject({
      method: "PATCH",
      url: `/meta/doc-conversions/${quoteToOrderId}`,
      headers: authAdmin(),
      payload: { expectedRevision: 99, label: "Stale" },
    });
    expect(stalePatch.statusCode).toBe(409);

    const okPatch = await app.inject({
      method: "PATCH",
      url: `/meta/doc-conversions/${quoteToOrderId}`,
      headers: authAdmin(),
      payload: { expectedRevision: 1, label: "Quote to Sales Order" },
    });
    expect(okPatch.statusCode).toBe(200);
    expect((okPatch.json() as DocConversionDto).label).toBe("Quote to Sales Order");
    expect((okPatch.json() as DocConversionDto).revision).toBe(2);

    // .smapp export includes docConversions
    const exportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/export`,
      headers: authAdmin(),
      payload: { version: "1.0.0" },
    });
    expect(exportRes.statusCode).toBe(200);
    const pkg = (exportRes.json() as { package: SmappPackage }).package;
    expect(pkg.docConversions).toBeDefined();
    expect(pkg.docConversions).toHaveLength(1);
    expect(pkg.docConversions?.[0]?.name).toBe("quote_to_order");

    // Delete & re-apply package -> restored!
    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/doc-conversions/${quoteToOrderId}`,
      headers: authAdmin(),
    });
    expect(delRes.statusCode).toBe(204);

    const applyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin(),
      payload: { package: pkg, mode: "install_or_upgrade" },
    });
    expect(applyRes.statusCode).toBe(200);

    const afterList = await app.inject({
      method: "GET",
      url: `/meta/doc-conversions?sourceModelId=${quoteModelId}`,
      headers: authAdmin(),
    });
    expect(afterList.statusCode).toBe(200);
    const restored = (afterList.json() as { items: DocConversionDto[] }).items;
    expect(restored).toHaveLength(1);
    const firstRestored = restored[0];
    if (!firstRestored) throw new Error("Expected restored doc conversion rule");
    quoteToOrderId = firstRestored.id;

    // Unlock package_managed for subsequent tests if needed
    await db
      .updateTable("_sys_doc_conversions")
      .set({ package_managed: false })
      .where("id", "=", quoteToOrderId)
      .execute();
  });

  it("D305: preview validates allowedStates (409 INVALID_CONVERSION_STATE) & computes exact Decimal remaining qty", async () => {
    const { quote: draftQuote } = await createQuoteWithLine(
      companyAId,
      "draft",
      "Acme Draft",
      "Widget A",
      "10",
    );

    const badStateRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${draftQuote.id}/conversions/quote_to_order/preview`,
      headers: authAdmin(companyAId),
    });
    expect(badStateRes.statusCode).toBe(409);
    expect((badStateRes.json() as { error: { code: string } }).error.code).toBe(
      "INVALID_CONVERSION_STATE",
    );

    const { quote: approvedQuote, quoteLine } = await createQuoteWithLine(
      companyAId,
      "approved",
      "Acme Approved",
      "Widget B",
      "10.500000",
    );
    const okPreview = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${approvedQuote.id}/conversions/quote_to_order/preview`,
      headers: authAdmin(companyAId),
    });
    expect(okPreview.statusCode).toBe(200);
    const body = okPreview.json() as DocConversionPreviewResponse;
    expect(body.headerValues).toEqual({
      customer: "Acme Approved",
      source_tag: "from_quote",
    });
    expect(body.lines).toHaveLength(1);
    expect(body.lines[0]?.sourceLineId).toBe(quoteLine.id);
    expect(body.lines[0]?.originalQty).toBe("10.5");
    expect(body.lines[0]?.remainingQty).toBe("10.5");
    expect(body.lines[0]?.isFullyConverted).toBe(false);
  });

  it("D306: execute converts header + O2M lines, creates _sys_doc_links + _sys_doc_line_links, logs Chatter notes", async () => {
    const { quote, quoteLine } = await createQuoteWithLine(
      companyAId,
      "approved",
      "Globex",
      "Gadget X",
      "7",
    );

    const execRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order/execute`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(execRes.statusCode).toBe(201);
    const result = execRes.json() as ExecuteDocConversionResponse;
    expect(result.targetModelApiName).toBe("order");
    expect(result.convertedLineCount).toBe(1);
    expect(result.targetRecord.customer).toBe("Globex");
    expect(result.targetRecord.source_tag).toBe("from_quote");

    // Verify _sys_doc_links + _sys_doc_line_links
    const linkRow = await db
      .selectFrom("_sys_doc_links")
      .selectAll()
      .where("id", "=", result.docLinkId)
      .executeTakeFirst();
    expect(linkRow).toBeDefined();
    expect(linkRow?.source_record_id).toBe(quote.id);
    expect(linkRow?.target_record_id).toBe(result.targetRecordId);

    const lineLinks = await db
      .selectFrom("_sys_doc_line_links")
      .selectAll()
      .where("doc_link_id", "=", result.docLinkId)
      .execute();
    expect(lineLinks).toHaveLength(1);
    expect(lineLinks[0]?.source_line_id).toBe(quoteLine.id);

    // Verify Chatter notes on both source & target
    const chatterRows = await db
      .selectFrom("_sys_chatter_messages")
      .select(["record_id", "body", "message_kind"])
      .where("record_id", "in", [quote.id, result.targetRecordId])
      .execute();
    const sourceNote = chatterRows.find((r) => r.record_id === quote.id);
    const targetNote = chatterRows.find((r) => r.record_id === result.targetRecordId);
    expect(sourceNote?.message_kind).toBe("system");
    expect(targetNote?.message_kind).toBe("system");
  });

  it("D307: Partial conversion (6 of 10, then 4 of 10) tracks cumulative exact Decimal qty; requesting 5 when 4 remain -> 409 OVER_CONVERSION_NOT_ALLOWED", async () => {
    const { quote, quoteLine } = await createQuoteWithLine(
      companyAId,
      "approved",
      "Partial Corp",
      "Item P",
      "10",
    );

    const part1 = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order/execute`,
      headers: authAdmin(companyAId),
      payload: { lines: [{ sourceLineId: quoteLine.id, qty: "6" }] },
    });
    expect(part1.statusCode).toBe(201);

    // Attempting 5 when only 4 remain -> 409 OVER_CONVERSION_NOT_ALLOWED
    const overRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order/execute`,
      headers: authAdmin(companyAId),
      payload: { lines: [{ sourceLineId: quoteLine.id, qty: "5" }] },
    });
    expect(overRes.statusCode).toBe(409);
    expect((overRes.json() as { error: { code: string } }).error.code).toBe(
      "OVER_CONVERSION_NOT_ALLOWED",
    );

    // Convert remaining 4 -> succeeds
    const part2 = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order/execute`,
      headers: authAdmin(companyAId),
      payload: { lines: [{ sourceLineId: quoteLine.id, qty: "4" }] },
    });
    expect(part2.statusCode).toBe(201);

    // Preview shows 0 remaining & fully converted
    const previewAfter = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order/preview`,
      headers: authAdmin(companyAId),
    });
    expect(previewAfter.statusCode).toBe(200);
    const pBody = previewAfter.json() as DocConversionPreviewResponse;
    expect(pBody.lines[0]?.alreadyConvertedQty).toBe("10");
    expect(pBody.lines[0]?.remainingQty).toBe("0");
    expect(pBody.lines[0]?.isFullyConverted).toBe(true);
  });

  it("D308: allowMultiple: false blocks second conversion (409 CONVERSION_ALREADY_COMPLETED); allowPartial: false rejects partial qty", async () => {
    const ruleRes = await app.inject({
      method: "POST",
      url: "/meta/doc-conversions",
      headers: authAdmin(),
      payload: {
        sourceModelId: quoteModelId,
        targetModelId: orderModelId,
        name: "quote_to_order_strict",
        label: "Strict Convert",
        stateField: "state",
        allowedStates: ["approved"],
        headerMappings: [{ sourceField: "customer", targetField: "customer" }],
        lineMapping: {
          sourceO2mField: "lines",
          targetO2mField: "lines",
          sourceQtyField: "qty",
          targetQtyField: "qty",
          fieldMappings: [{ sourceField: "product", targetField: "product" }],
        },
        allowPartial: false,
        allowMultiple: false,
        enabled: true,
      },
    });
    expect(ruleRes.statusCode).toBe(201);

    const { quote, quoteLine } = await createQuoteWithLine(
      companyAId,
      "approved",
      "Strict Co",
      "Strict Item",
      "8",
    );

    // Partial qty rejected when allowPartial: false
    const partialRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order_strict/execute`,
      headers: authAdmin(companyAId),
      payload: { lines: [{ sourceLineId: quoteLine.id, qty: "3" }] },
    });
    expect(partialRes.statusCode).toBe(400);
    expect((partialRes.json() as { error: { code: string } }).error.code).toBe(
      "INVALID_CONVERSION_INPUT",
    );

    // Full conversion succeeds
    const fullRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order_strict/execute`,
      headers: authAdmin(companyAId),
      payload: { lines: [{ sourceLineId: quoteLine.id, qty: "8" }] },
    });
    expect(fullRes.statusCode).toBe(201);

    // Second conversion blocked when allowMultiple: false
    const secondRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order_strict/execute`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(secondRes.statusCode).toBe(409);
    expect((secondRes.json() as { error: { code: string } }).error.code).toBe(
      "CONVERSION_ALREADY_COMPLETED",
    );
  });

  it("D309: GET /data/:app/:model/:id/doc-links returns outgoing/incoming with strict company isolation (404 cross-company)", async () => {
    const { quote } = await createQuoteWithLine(
      companyAId,
      "approved",
      "Isolated A",
      "Iso Item",
      "2",
    );

    const execRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order/execute`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(execRes.statusCode).toBe(201);
    const converted = execRes.json() as ExecuteDocConversionResponse;

    const srcLinksRes = await app.inject({
      method: "GET",
      url: `/data/sales/quote/${quote.id}/doc-links`,
      headers: authAdmin(companyAId),
    });
    expect(srcLinksRes.statusCode).toBe(200);
    const srcLinks = srcLinksRes.json() as RecordDocLinksResponse;
    expect(srcLinks.outgoing).toHaveLength(1);
    expect(srcLinks.outgoing[0]?.recordId).toBe(converted.targetRecordId);
    expect(srcLinks.incoming).toHaveLength(0);

    const tgtLinksRes = await app.inject({
      method: "GET",
      url: `/data/sales/order/${converted.targetRecordId}/doc-links`,
      headers: authAdmin(companyAId),
    });
    expect(tgtLinksRes.statusCode).toBe(200);
    const tgtLinks = tgtLinksRes.json() as RecordDocLinksResponse;
    expect(tgtLinks.incoming).toHaveLength(1);
    expect(tgtLinks.incoming[0]?.recordId).toBe(quote.id);
    expect(tgtLinks.outgoing).toHaveLength(0);

    // Cross-company access -> 404
    const crossRes = await app.inject({
      method: "GET",
      url: `/data/sales/quote/${quote.id}/doc-links`,
      headers: authAdmin(companyBId),
    });
    expect(crossRes.statusCode).toBe(404);
  });

  it("D310: LunarScript doc.convert(...) works in action script and blocks dry-run", async () => {
    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: authAdmin(),
      payload: {
        appId,
        modelId: quoteModelId,
        name: "convert_quote_script",
        label: "Convert Quote Script",
        trigger: "action",
        sourceTs: `
          const res = doc.convert({
            app: "sales",
            model: "quote",
            recordId: ctx.record.id,
            rule: "quote_to_order",
          });
          return { targetRecordId: res.targetRecordId, docLinkId: res.docLinkId };
        `,
        enabled: true,
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    convertScriptId = (scriptRes.json() as ScriptDto).id;

    const actionRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: authAdmin(),
      payload: {
        appId,
        modelId: quoteModelId,
        scriptId: convertScriptId,
        name: "convert_quote_action",
        label: "Convert Quote",
        placement: "form",
      },
    });
    expect(actionRes.statusCode).toBe(201);

    const { quote } = await createQuoteWithLine(
      companyAId,
      "approved",
      "Scripted Co",
      "Script Item",
      "3",
    );

    // Dry-run blocks doc.convert
    const dryRunRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${convertScriptId}/test`,
      headers: authAdmin(companyAId),
      payload: {
        record: { id: quote.id, customer: "Scripted Co", state: "approved" },
        companyId: companyAId,
      },
    });
    expect(dryRunRes.statusCode).toBe(200);
    const dryBody = dryRunRes.json() as { status: string; errorMessage?: string };
    expect(dryBody.status).toBe("error");
    expect(dryBody.errorMessage ?? "").toContain("DRY_RUN_BLOCKED");

    // Live run executes doc.convert via action endpoint
    const liveRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/actions/convert_quote_action`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(liveRes.statusCode, liveRes.body).toBe(200);
    const liveBody = liveRes.json() as {
      result?: { targetRecordId: string; docLinkId: string };
    };
    expect(liveBody.result?.targetRecordId).toBeTruthy();
    expect(liveBody.result?.docLinkId).toBeTruthy();
  });

  it("D311: RBAC — non-admin gets 403 on /meta/doc-conversions; user lacking create on target model gets 403 on preview/execute", async () => {
    const nonAdminMeta = await app.inject({
      method: "GET",
      url: "/meta/doc-conversions",
      headers: authReader(),
    });
    expect(nonAdminMeta.statusCode).toBe(403);

    const { quote } = await createQuoteWithLine(
      companyAId,
      "approved",
      "RBAC Co",
      "RBAC Item",
      "1",
    );

    const readerPreview = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order/preview`,
      headers: authReader(companyAId),
    });
    expect(readerPreview.statusCode).toBe(403);

    const readerExec = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quote.id}/conversions/quote_to_order/execute`,
      headers: authReader(companyAId),
      payload: {},
    });
    expect(readerExec.statusCode).toBe(403);
  });
});
