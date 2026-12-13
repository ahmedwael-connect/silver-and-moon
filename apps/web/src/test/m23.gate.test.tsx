import { ORM_MAX_INCLUDE_FIELDS, ORM_OPERATORS } from "@erp/shared";
import { describe, expect, it } from "vitest";
import {
  appendSnippetToSource,
  buildOrmSnippet,
  ORM_SNIPPET_KINDS,
} from "../features/builder/scripts/script-editor-helpers.js";
import arJson from "../lib/i18n/ar.json";
import enJson from "../lib/i18n/en.json";

describe("M23 Fluent ORM SDK v3 — Web Unit Gate (V163–V166)", () => {
  it("V163: shared ORM_MAX_INCLUDE_FIELDS and ORM_OPERATORS contracts match spec", () => {
    expect(ORM_MAX_INCLUDE_FIELDS).toBe(5);
    expect(ORM_OPERATORS).toEqual([
      "eq",
      "neq",
      "gt",
      "gte",
      "lt",
      "lte",
      "in",
      "notIn",
      "contains",
      "startsWith",
      "isNull",
    ]);
    expect(ORM_SNIPPET_KINDS.length).toBe(7);
  });

  it("V164: buildOrmSnippet generates env.<app>.<model> and env.current.<model> snippets", () => {
    for (const kind of ORM_SNIPPET_KINDS) {
      const code = buildOrmSnippet(kind, "sales", "order");
      expect(code.length).toBeGreaterThan(10);
      if (kind === "logNote" || kind === "scheduleActivity" || kind === "transition") {
        expect(code).toContain("env.current.order.");
      } else {
        expect(code).toContain("env.sales.order.");
      }
    }
  });

  it("V165: appendSnippetToSource appends cleanly to empty or existing script buffers", () => {
    expect(appendSnippetToSource("", "const x = 1;")).toBe("const x = 1;");
    expect(appendSnippetToSource("   \n  ", "const x = 1;")).toBe("const x = 1;");
    expect(appendSnippetToSource("const a = 0;\n\n", "const b = 1;")).toBe(
      "const a = 0;\nconst b = 1;",
    );
  });

  it("V166: en.json and ar.json have 100% parity for M23 script snippet keys", () => {
    const enSnippets = enJson.builder.scripts.editor.snippets;
    const arSnippets = arJson.builder.scripts.editor.snippets;
    const enKeys = Object.keys(enSnippets).sort();
    const arKeys = Object.keys(arSnippets).sort();
    expect(arKeys).toEqual(enKeys);
    for (const key of enKeys) {
      const enVal = enSnippets[key as keyof typeof enSnippets];
      const arVal = arSnippets[key as keyof typeof arSnippets];
      expect(enVal.trim().length).toBeGreaterThan(0);
      expect(arVal.trim().length).toBeGreaterThan(0);
    }
    expect(enSnippets.insertedToast).toContain("{{label}}");
    expect(arSnippets.insertedToast).toContain("{{label}}");
  });
});
