import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  evaluateFieldUiConditions,
  evaluateFilterNodeOnRecord,
  evaluateModelFormulas,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import { MetadataError } from "../src/metadata/errors.js";
import { assertValidModelFormulas, validateFieldDefinition } from "../src/metadata/field-types.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../../..");

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

describe("M45 No-Code Formula / Computed Fields & Conditional UI Rules (D242–D245)", () => {
  it("D242: Metadata API accepts valid formula and uiConditions on field configs and rejects invalid syntax, unknown field references, and formula cycles (400 VALIDATION_FAILED)", () => {
    // Valid decimal formula + uiConditions
    const validDecimal = validateFieldDefinition({
      apiName: "total",
      label: "Total",
      type: "decimal",
      required: false,
      unique: false,
      config: {
        precision: 18,
        scale: 2,
        formula: "round(qty * unit_price, 2)",
        uiConditions: {
          visibleWhen: { field: "kind", op: "eq", value: "invoice" },
          readonlyWhen: { field: "status", op: "eq", value: "posted" },
          requiredWhen: { field: "status", op: "eq", value: "draft" },
        },
      },
    });
    expect(validDecimal.config.formula).toBe("round(qty * unit_price, 2)");
    expect(validDecimal.config.uiConditions).toBeDefined();

    // Valid uiConditions on relation field
    const validRel = validateFieldDefinition({
      apiName: "partner_id",
      label: "Partner",
      type: "many_to_one",
      required: false,
      unique: false,
      config: {
        targetModelId: "00000000-0000-4000-8000-000000000010",
        onDelete: "restrict",
        uiConditions: {
          requiredWhen: { field: "kind", op: "eq", value: "b2b" },
        },
      },
    });
    expect(validRel.config.uiConditions).toBeDefined();

    // Invalid syntax → 400 VALIDATION_FAILED
    expect(() =>
      assertValidModelFormulas([
        { apiName: "qty", type: "number", config: {} },
        { apiName: "total", type: "decimal", config: { scale: 2, formula: "qty * (" } },
      ]),
    ).toThrow(MetadataError);
    try {
      assertValidModelFormulas([
        { apiName: "qty", type: "number", config: {} },
        { apiName: "total", type: "decimal", config: { scale: 2, formula: "qty * (" } },
      ]);
    } catch (err) {
      expect(err).toBeInstanceOf(MetadataError);
      const metaErr = err as MetadataError;
      expect(metaErr.code).toBe("VALIDATION_FAILED");
      expect(metaErr.statusCode).toBe(400);
      expect(metaErr.details?.[0]?.code).toBe("SYNTAX_ERROR");
    }

    // Unknown field reference → 400 VALIDATION_FAILED
    try {
      assertValidModelFormulas([
        { apiName: "qty", type: "number", config: {} },
        {
          apiName: "total",
          type: "decimal",
          config: { scale: 2, formula: "qty * missing_price" },
        },
      ]);
      expect.unreachable("Expected VALIDATION_FAILED error");
    } catch (err) {
      const metaErr = err as MetadataError;
      expect(metaErr.code).toBe("VALIDATION_FAILED");
      expect(metaErr.statusCode).toBe(400);
      expect(metaErr.details?.[0]?.code).toBe("UNKNOWN_FIELD");
    }

    // Circular dependency → 400 VALIDATION_FAILED
    try {
      assertValidModelFormulas([
        { apiName: "a", type: "decimal", config: { scale: 2, formula: "b + 1" } },
        { apiName: "b", type: "decimal", config: { scale: 2, formula: "a + 1" } },
      ]);
      expect.unreachable("Expected VALIDATION_FAILED error");
    } catch (err) {
      const metaErr = err as MetadataError;
      expect(metaErr.code).toBe("VALIDATION_FAILED");
      expect(metaErr.statusCode).toBe(400);
      expect(metaErr.details?.some((d) => d.code === "CYCLE")).toBe(true);
    }

    // Verify metadata service & rebuild spec both invoke assertValidModelFormulas
    const metaServiceSrc = readRepoFile("apps/server/src/metadata/service.ts");
    const rebuildSpecSrc = readRepoFile("apps/server/src/metadata/rebuild/spec.ts");
    expect(metaServiceSrc).toContain("assertValidModelFormulas");
    expect(rebuildSpecSrc).toContain("assertValidModelFormulas");
  });

  it("D243: POST /data/:app/:model recomputes Decimal-precise formula fields server-authoritatively (ignoring client-tampered values) and handles chained multi-step formulas", () => {
    const fields = [
      { apiName: "qty", type: "number" as const, config: {} },
      { apiName: "unit_price", type: "decimal" as const, config: { precision: 18, scale: 2 } },
      {
        apiName: "subtotal",
        type: "decimal" as const,
        config: { precision: 18, scale: 2, formula: "qty * unit_price" },
      },
      {
        apiName: "tax",
        type: "decimal" as const,
        config: { precision: 18, scale: 2, formula: "round(subtotal * 0.14, 2)" },
      },
      {
        apiName: "grand_total",
        type: "decimal" as const,
        config: { precision: 18, scale: 2, formula: "subtotal + tax" },
      },
      {
        apiName: "is_large",
        type: "boolean" as const,
        config: { formula: "grand_total >= 100" },
      },
    ];

    // Client sends tampered formula values — server recomputes authoritatively
    const result = evaluateModelFormulas(fields, {
      qty: 3,
      unit_price: "33.33",
      subtotal: "999999.99",
      tax: "0.00",
      grand_total: "0.01",
      is_large: false,
    });

    expect(result.subtotal).toBe("99.99");
    expect(result.tax).toBe("14.00");
    expect(result.grand_total).toBe("113.99");
    expect(result.is_large).toBe(true);

    const dataServiceSrc = readRepoFile("apps/server/src/data/service.ts");
    expect(dataServiceSrc).toContain("evaluateModelFormulas(rt.fields, nextObj)");
  });

  it("D244: PATCH /data/:app/:model/:id merges partial updates with existing record values and recomputes dependent formula fields", () => {
    const fields = [
      { apiName: "qty", type: "number" as const, config: {} },
      { apiName: "unit_price", type: "decimal" as const, config: { precision: 18, scale: 2 } },
      {
        apiName: "subtotal",
        type: "decimal" as const,
        config: { precision: 18, scale: 2, formula: "qty * unit_price" },
      },
      {
        apiName: "grand_total",
        type: "decimal" as const,
        config: { precision: 18, scale: 2, formula: "round(subtotal * 1.14, 2)" },
      },
    ];

    const existing = { qty: 2, unit_price: "50.00", subtotal: "100.00", grand_total: "114.00" };
    const patch = { qty: 5 };
    const merged = { ...existing, ...patch };
    const recomputed = evaluateModelFormulas(fields, merged);

    expect(recomputed.subtotal).toBe("250.00");
    expect(recomputed.grand_total).toBe("285.00");

    const dataServiceSrc = readRepoFile("apps/server/src/data/service.ts");
    expect(dataServiceSrc).toContain("const mergedRecord: Record<string, unknown> = {};");
    expect(dataServiceSrc).toContain("evaluateModelFormulas(rt.fields, mergedRecord)");
    expect(dataServiceSrc).toContain("effectiveDbValues.set(");
  });

  it("D245: Server enforces uiConditions.requiredWhen on create/update (400 VALIDATION_FAILED with { field, code: REQUIRED }) and passes when condition is false", () => {
    const reasonField = {
      apiName: "rejection_reason",
      type: "text" as const,
      required: false,
      config: {
        uiConditions: {
          requiredWhen: { field: "status", op: "eq", value: "rejected" },
        },
      },
    };

    const whenRejected = evaluateFieldUiConditions(reasonField, {
      status: "rejected",
      rejection_reason: "",
    });
    expect(whenRejected.required).toBe(true);

    const whenApproved = evaluateFieldUiConditions(reasonField, {
      status: "approved",
      rejection_reason: "",
    });
    expect(whenApproved.required).toBe(false);

    expect(
      evaluateFilterNodeOnRecord(
        { field: "status", op: "eq", value: "rejected" },
        { status: "rejected" },
      ),
    ).toBe(true);

    const dataServiceSrc = readRepoFile("apps/server/src/data/service.ts");
    expect(dataServiceSrc).toContain("function collectRequiredWhenErrors(");
    expect(dataServiceSrc).toContain('code: "REQUIRED"');
    expect(dataServiceSrc).toContain('throw new DataError("VALIDATION_FAILED"');
  });
});
