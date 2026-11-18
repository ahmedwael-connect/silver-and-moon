import { describe, expect, it } from "vitest";
import { MetadataError } from "../src/metadata/errors.js";
import {
  fkConstraintName,
  generateId,
  ixIndexName,
  physicalColumnName,
  physicalSchemaName,
  physicalTableName,
  uqConstraintName,
} from "../src/metadata/ids.js";
import { RESERVED_FIELD_NAMES, validateApiName } from "../src/metadata/names.js";

describe("metadata ids", () => {
  it("generates 16 lowercase hex chars with no duplicates across 10,000 IDs", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 10_000; i += 1) {
      const id = generateId();
      expect(id).toMatch(/^[0-9a-f]{16}$/);
      ids.add(id);
    }
    expect(ids.size).toBe(10_000);
  });

  it("derives physical names under 63 characters", () => {
    const id = generateId();
    const names = [
      physicalSchemaName(id),
      physicalTableName(id),
      physicalColumnName(id),
      fkConstraintName(id),
      uqConstraintName(id),
      ixIndexName(id),
    ];

    expect(names[0]).toBe(`a_${id}`);
    expect(names[1]).toBe(`m_${id}`);
    expect(names[2]).toBe(`f_${id}`);
    expect(names[3]).toBe(`fk_${id}`);
    expect(names[4]).toBe(`uq_${id}`);
    expect(names[5]).toBe(`ix_${id}`);

    for (const name of names) {
      expect(name.length).toBeLessThan(63);
    }
  });
});

describe("metadata api_name validation", () => {
  it("accepts valid lowercase snake_case names up to 40 chars", () => {
    expect(() => validateApiName("a", "app")).not.toThrow();
    expect(() => validateApiName("inventory_app_2", "app")).not.toThrow();
    expect(() => validateApiName("a".repeat(40), "field")).not.toThrow();
    // Reserved field names are allowed for app/model, only blocked for field.
    expect(() => validateApiName("id", "model")).not.toThrow();
  });

  it("rejects invalid api_name values", () => {
    const invalid = [
      "",
      "Inventory",
      "my app",
      "1abc",
      "bad-name",
      'x"; DROP TABLE y; --',
      "a".repeat(41),
    ];
    for (const name of invalid) {
      expect(() => validateApiName(name, "field")).toThrowError(MetadataError);
    }
  });

  it("rejects reserved field names", () => {
    for (const reserved of RESERVED_FIELD_NAMES) {
      expect(() => validateApiName(reserved, "field")).toThrowError(MetadataError);
    }
  });
});
