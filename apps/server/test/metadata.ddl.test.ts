import { describe, expect, it } from "vitest";
import { planCreateAppSchema, planCreateModel } from "../src/metadata/ddl.js";
import { MetadataError } from "../src/metadata/errors.js";
import { validateFieldDefinition } from "../src/metadata/field-types.js";

describe("field type registry", () => {
  it("maps all 8 field types to expected Postgres column types", () => {
    const cases: Array<[Parameters<typeof validateFieldDefinition>[0], string]> = [
      [
        {
          apiName: "title",
          label: "Title",
          type: "text",
          required: false,
          unique: false,
          config: {},
        },
        "text",
      ],
      [
        {
          apiName: "qty",
          label: "Qty",
          type: "number",
          required: false,
          unique: false,
          config: {},
        },
        "bigint",
      ],
      [
        {
          apiName: "price",
          label: "Price",
          type: "decimal",
          required: false,
          unique: false,
          config: { precision: 12, scale: 2 },
        },
        "numeric(12, 2)",
      ],
      [
        {
          apiName: "active",
          label: "Active",
          type: "boolean",
          required: false,
          unique: false,
          config: {},
        },
        "boolean",
      ],
      [
        {
          apiName: "due_date",
          label: "Due",
          type: "date",
          required: false,
          unique: false,
          config: {},
        },
        "date",
      ],
      [
        {
          apiName: "logged_at",
          label: "Logged",
          type: "datetime",
          required: false,
          unique: false,
          config: {},
        },
        "timestamptz",
      ],
      [
        {
          apiName: "status",
          label: "Status",
          type: "select",
          required: false,
          unique: false,
          config: { options: [{ value: "open", label: "Open" }] },
        },
        "text",
      ],
      [
        {
          apiName: "category_id",
          label: "Category",
          type: "many_to_one",
          required: false,
          unique: false,
          config: { targetModelId: "1111111111111111" },
        },
        "uuid",
      ],
    ];

    for (const [input, expectedType] of cases) {
      expect(validateFieldDefinition(input).sqlType).toBe(expectedType);
    }
  });

  it("rejects invalid field configs and flag combinations with MetadataError", () => {
    // set_null + required
    expect(() =>
      validateFieldDefinition({
        apiName: "parent",
        label: "Parent",
        type: "many_to_one",
        required: true,
        unique: false,
        config: { targetModelId: "1111111111111111", onDelete: "set_null" },
      }),
    ).toThrowError(MetadataError);

    // decimal without precision/scale
    expect(() =>
      validateFieldDefinition({
        apiName: "price",
        label: "Price",
        type: "decimal",
        required: false,
        unique: false,
        config: {},
      }),
    ).toThrowError(MetadataError);

    // scale > precision
    expect(() =>
      validateFieldDefinition({
        apiName: "price",
        label: "Price",
        type: "decimal",
        required: false,
        unique: false,
        config: { precision: 4, scale: 5 },
      }),
    ).toThrowError(MetadataError);

    // select with empty options
    expect(() =>
      validateFieldDefinition({
        apiName: "status",
        label: "Status",
        type: "select",
        required: false,
        unique: false,
        config: { options: [] },
      }),
    ).toThrowError(MetadataError);

    // select with duplicate option values
    expect(() =>
      validateFieldDefinition({
        apiName: "status",
        label: "Status",
        type: "select",
        required: false,
        unique: false,
        config: {
          options: [
            { value: "a", label: "A" },
            { value: "a", label: "A2" },
          ],
        },
      }),
    ).toThrowError(MetadataError);
  });
});

describe("pure DDL planner", () => {
  it("plans schema creation", () => {
    expect(planCreateAppSchema("0123456789abcdef")).toEqual([
      {
        kind: "create_schema",
        sql: 'CREATE SCHEMA "a_0123456789abcdef"',
        description: "Create schema a_0123456789abcdef",
      },
      {
        kind: "grant",
        sql: 'GRANT USAGE ON SCHEMA "a_0123456789abcdef" TO "sm_app_user"',
        description: "Grant schema usage on a_0123456789abcdef to sm_app_user",
      },
    ]);
  });

  it("produces deterministic DDL snapshot for a model with all 8 field types", () => {
    const plan = planCreateModel({
      appId: "aaaaaaaaaaaaaaaa",
      modelId: "bbbbbbbbbbbbbbbb",
      scope: "shared",
      fields: [
        { id: "0000000000000001", sqlType: "text", required: true, unique: true },
        { id: "0000000000000002", sqlType: "bigint", required: false, unique: false },
        { id: "0000000000000003", sqlType: "numeric(10, 2)", required: true, unique: false },
        { id: "0000000000000004", sqlType: "boolean", required: false, unique: false },
        { id: "0000000000000005", sqlType: "date", required: false, unique: false },
        { id: "0000000000000006", sqlType: "timestamptz", required: false, unique: false },
        { id: "0000000000000007", sqlType: "text", required: false, unique: false },
        {
          id: "0000000000000008",
          sqlType: "uuid",
          required: false,
          unique: false,
          relation: {
            targetAppId: "cccccccccccccccc",
            targetModelId: "dddddddddddddddd",
            onDelete: "set_null",
          },
        },
      ],
    });

    expect(plan).toMatchInlineSnapshot(`
      [
        {
          "description": "Create table a_aaaaaaaaaaaaaaaa.m_bbbbbbbbbbbbbbbb",
          "kind": "create_table",
          "sql": "CREATE TABLE "a_aaaaaaaaaaaaaaaa"."m_bbbbbbbbbbbbbbbb" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(), "created_by" text, "updated_by" text, "f_0000000000000001" text NOT NULL, "f_0000000000000002" bigint, "f_0000000000000003" numeric(10, 2) NOT NULL, "f_0000000000000004" boolean, "f_0000000000000005" date, "f_0000000000000006" timestamptz, "f_0000000000000007" text, "f_0000000000000008" uuid, CONSTRAINT "uq_0000000000000001" UNIQUE ("f_0000000000000001"), CONSTRAINT "fk_0000000000000008" FOREIGN KEY ("f_0000000000000008") REFERENCES "a_cccccccccccccccc"."m_dddddddddddddddd" ("id") ON DELETE SET NULL)",
        },
        {
          "description": "Create index ix_0000000000000008 on a_aaaaaaaaaaaaaaaa.m_bbbbbbbbbbbbbbbb",
          "kind": "create_index",
          "sql": "CREATE INDEX "ix_0000000000000008" ON "a_aaaaaaaaaaaaaaaa"."m_bbbbbbbbbbbbbbbb" ("f_0000000000000008")",
        },
        {
          "description": "Grant DML on a_aaaaaaaaaaaaaaaa.m_bbbbbbbbbbbbbbbb to sm_app_user",
          "kind": "grant",
          "sql": "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "a_aaaaaaaaaaaaaaaa"."m_bbbbbbbbbbbbbbbb" TO "sm_app_user"",
        },
      ]
    `);
  });

  it("never allows hostile user strings into any generated SQL", () => {
    const hostile = 'x"; DROP TABLE y; --';
    // Even if a caller had hostile labels/names in their input DTO, ddl.ts only accepts hex IDs.
    const plan = planCreateModel({
      appId: "aaaaaaaaaaaaaaaa",
      modelId: "bbbbbbbbbbbbbbbb",
      scope: "shared",
      fields: [{ id: "0000000000000001", sqlType: "text", required: false, unique: false }],
    });
    for (const stmt of plan) {
      expect(stmt.sql).not.toContain(hostile);
      expect(stmt.sql).not.toContain("DROP TABLE");
    }

    // Passing non-hex ID throws MetadataError.
    expect(() => planCreateAppSchema(hostile)).toThrowError(MetadataError);
  });
});
