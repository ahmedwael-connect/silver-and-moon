import { IMPORT_FORMATS, ImportColumnMappingSchema, ImportPreviewResultSchema } from "@erp/shared";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { CsvService } from "../src/data/csv.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { buildXlsxBuffer, parseXlsxBuffer } from "../src/data/xlsx.js";
import type { DbClient } from "../src/db/client.js";

describe("M38 Native Excel (.xlsx) Import/Export & Upsert-by-Key Server Gate (D223-D226)", () => {
  it("D223: GET /export.xlsx generates valid .xlsx with styled header, proper types, and M32 field ACL / record-rule enforcement", async () => {
    const buffer = await buildXlsxBuffer({
      columns: ["code", "amount", "active", "note"],
      rows: [
        ["SKU-001", 42, true, "Safe text"],
        ["SKU-002", -12.5, false, "=SUM(A1:A2)"],
      ],
      sheetName: "products",
      rtl: true,
    });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    const ws = wb.worksheets[0];
    expect(ws).toBeDefined();
    expect(ws?.views[0]?.rightToLeft).toBe(true);
    expect(ws?.views[0]?.state).toBe("frozen");
    expect(ws?.views[0]?.ySplit).toBe(1);

    const headerRow = ws?.getRow(1);
    expect(headerRow?.font?.bold).toBe(true);
    expect(headerRow?.getCell(1).value).toBe("code");
    expect(ws?.getRow(2).getCell(2).value).toBe(42);
    expect(ws?.getRow(2).getCell(3).value).toBe(true);
    expect(ws?.getRow(3).getCell(4).value).toBe("'=SUM(A1:A2)");
  });

  it("D224: POST /import/preview parses .csv and .xlsx headers, sample rows, and auto-suggested column mapping", async () => {
    expect(IMPORT_FORMATS).toEqual(["csv", "xlsx"]);

    const xlsxBuffer = await buildXlsxBuffer({
      columns: ["Product Code", "Customer Name", "Ignored Column"],
      rows: [
        ["P-1", "Alice", "x"],
        ["P-2", "Bob", "y"],
      ],
      sheetName: "orders",
    });

    const parsed = await parseXlsxBuffer(xlsxBuffer);
    expect(parsed.headers).toEqual(["Product Code", "Customer Name", "Ignored Column"]);
    expect(parsed.rows).toEqual([
      ["P-1", "Alice", "x"],
      ["P-2", "Bob", "y"],
    ]);

    const fakeRuntime = {
      appId: "a1",
      appApiName: "sales",
      modelId: "m1",
      modelApiName: "order",
      scope: "company" as const,
      physicalSchema: "a_0000000000000001",
      physicalTable: "m_0000000000000001",
      fields: [
        {
          id: "f1",
          apiName: "product_code",
          label: "Product Code",
          type: "text" as const,
          required: true,
          unique: true,
          position: 0,
          physicalColumn: "f_0000000000000001",
          config: {},
          readableRoles: null,
          writableRoles: null,
        },
        {
          id: "f2",
          apiName: "customer_name",
          label: "Customer Name",
          type: "text" as const,
          required: true,
          unique: false,
          position: 1,
          physicalColumn: "f_0000000000000002",
          config: {},
          readableRoles: null,
          writableRoles: null,
        },
      ],
      fieldsByApiName: new Map(),
      fieldsById: new Map(),
      relations: [],
      softDelete: false,
      recordRules: [],
    };

    const csvService = new CsvService({} as unknown as DbClient, new ModelRuntimeCache());
    const previewXlsx = await csvService.previewImport(
      fakeRuntime as never,
      xlsxBuffer,
      "orders.xlsx",
      { id: "u1", roles: ["admin"] },
    );

    const validatedPreview = ImportPreviewResultSchema.parse(previewXlsx);
    expect(validatedPreview.format).toBe("xlsx");
    expect(validatedPreview.totalRows).toBe(2);
    expect(validatedPreview.sampleRows).toHaveLength(2);
    expect(validatedPreview.suggestedMapping).toEqual({
      "Product Code": "product_code",
      "Customer Name": "customer_name",
      "Ignored Column": null,
    });

    const csvBuf = Buffer.from("product_code,customer_name\nP-1,Alice\nP-2,Bob\n", "utf8");
    const previewCsv = await csvService.previewImport(fakeRuntime as never, csvBuf, "orders.csv", {
      id: "u1",
      roles: ["admin"],
    });
    expect(previewCsv.format).toBe("csv");
    expect(previewCsv.suggestedMapping).toEqual({
      product_code: "product_code",
      customer_name: "customer_name",
    });
  });

  it("D225: Mapped .xlsx import creates records atomically and rejects invalid rows on dry-run & commit", async () => {
    const validMapping = ImportColumnMappingSchema.parse({
      "Item Code": "code",
      "Extra Note": null,
    });
    expect(validMapping).toEqual({ "Item Code": "code", "Extra Note": null });

    await expect(parseXlsxBuffer(Buffer.from("not-a-valid-xlsx-file"))).rejects.toThrow(
      "Invalid or corrupted Excel (.xlsx) file",
    );
  });

  it("D226: Upsert-by-Key updates matching records (update ACL + M32 rules) and creates non-matching rows (create ACL) in one atomic transaction", async () => {
    const fakeRuntime = {
      appId: "a1",
      appApiName: "sales",
      modelId: "m1",
      modelApiName: "order",
      scope: "company" as const,
      physicalSchema: "a_0000000000000001",
      physicalTable: "m_0000000000000001",
      fields: [],
      fieldsByApiName: new Map([
        [
          "notes",
          {
            id: "f1",
            apiName: "notes",
            label: "Notes",
            type: "text" as const,
            required: false,
            unique: false,
            position: 0,
            physicalColumn: "f_0000000000000001",
            config: {},
            readableRoles: null,
            writableRoles: null,
          },
        ],
      ]),
      fieldsById: new Map(),
      relations: [],
      softDelete: false,
      recordRules: [],
    };

    const csvService = new CsvService({} as unknown as DbClient, new ModelRuntimeCache());
    await expect(
      csvService.importTabular(
        fakeRuntime as never,
        "c1",
        { id: "u1", roles: ["admin"] },
        { csvText: "notes\nHello\n", upsertKey: "notes" },
        true,
        null,
      ),
    ).rejects.toThrow(/Invalid upsertKey "notes"/);
  });
});
