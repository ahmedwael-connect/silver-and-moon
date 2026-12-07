import type { CatalogModel, SavedViewDto } from "@erp/shared";
import { describe, expect, it } from "vitest";
import {
  getBulkEditableFields,
  hasExplicitListUrlParams,
  listStateToSavedViewConfig,
  resolveDefaultSavedView,
  savedViewConfigToUrlParams,
} from "@/features/records/bulk-views-helpers";
import { decodeListUrlState } from "@/features/records/list-state";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

function flattenKeysWithPlaceholders(
  obj: Record<string, unknown>,
  prefix = "",
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const [key, val] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof val === "string") {
      const matches = Array.from(val.matchAll(/\{\{(\w+)\}\}/g))
        .map((m) => m[1] ?? "")
        .sort();
      result.set(fullKey, matches);
    } else if (typeof val === "object" && val !== null && !Array.isArray(val)) {
      for (const [k, v] of flattenKeysWithPlaceholders(val as Record<string, unknown>, fullKey)) {
        result.set(k, v);
      }
    }
  }
  return result;
}

const SAMPLE_MODEL: CatalogModel = {
  apiName: "order",
  label: "Order",
  scope: "company",
  revision: 1,
  permissions: { read: true, create: true, update: true, delete: true },
  softDelete: true,
  displayField: "title",
  defaultColumns: ["title", "status", "total"],
  workflow: {
    fieldApiName: "status",
    initialState: "draft",
    lockedStates: ["posted"],
    transitions: [],
  },
  fields: [
    {
      apiName: "code",
      label: "Code",
      type: "text",
      required: true,
      unique: true,
      config: {},
      position: 1,
    },
    {
      apiName: "title",
      label: "Title",
      type: "text",
      required: true,
      unique: false,
      config: {},
      position: 2,
    },
    {
      apiName: "status",
      label: "Status",
      type: "select",
      required: true,
      unique: false,
      config: { options: ["draft", "posted"] },
      position: 3,
    },
    {
      apiName: "total",
      label: "Total",
      type: "decimal",
      required: false,
      unique: false,
      config: {},
      position: 4,
    },
    {
      apiName: "lines",
      label: "Lines",
      type: "one_to_many",
      required: false,
      unique: false,
      config: {},
      position: 5,
    },
    {
      apiName: "tags",
      label: "Tags",
      type: "many_to_many",
      required: false,
      unique: false,
      config: {},
      position: 6,
    },
  ],
};

function makeView(overrides: Partial<SavedViewDto>): SavedViewDto {
  return {
    id: "v1",
    companyId: "c1",
    modelId: "m1",
    ownerUserId: "u1",
    scope: "personal",
    targetRole: null,
    name: "View",
    isDefault: false,
    config: {},
    createdAt: "2026-12-07T00:00:00.000Z",
    updatedAt: "2026-12-07T00:00:00.000Z",
    ...overrides,
  };
}

describe("M15 Bulk List Actions & Saved Views (V143–V146)", () => {
  it("V143: getBulkEditableFields excludes unique, virtual (one_to_many/many_to_many), and workflow-protected fields", () => {
    const editable = getBulkEditableFields(SAMPLE_MODEL);
    const names = editable.map((f) => f.apiName);
    expect(names).toEqual(["title", "total"]);
    expect(names).not.toContain("code");
    expect(names).not.toContain("status");
    expect(names).not.toContain("lines");
    expect(names).not.toContain("tags");
  });

  it("V144: resolveDefaultSavedView enforces personal > role > company precedence", () => {
    const companyDef = makeView({ id: "v-co", scope: "company", isDefault: true });
    const roleDefOther = makeView({
      id: "v-role-other",
      scope: "role",
      targetRole: "finance",
      isDefault: true,
    });
    const roleDefMatch = makeView({
      id: "v-role-sales",
      scope: "role",
      targetRole: "sales",
      isDefault: true,
    });
    const personalDef = makeView({ id: "v-pers", scope: "personal", isDefault: true });

    expect(resolveDefaultSavedView([companyDef], ["sales"])?.id).toBe("v-co");
    expect(resolveDefaultSavedView([companyDef, roleDefOther], ["sales"])?.id).toBe("v-co");
    expect(resolveDefaultSavedView([companyDef, roleDefOther, roleDefMatch], ["sales"])?.id).toBe(
      "v-role-sales",
    );
    expect(resolveDefaultSavedView([companyDef, roleDefMatch, personalDef], ["sales"])?.id).toBe(
      "v-pers",
    );
    expect(resolveDefaultSavedView([makeView({ isDefault: false })], ["admin"])).toBeNull();
  });

  it("V145: hasExplicitListUrlParams and savedViewConfigToUrlParams / listStateToSavedViewConfig round-trip filters, sort, viewMode, and columns cleanly", () => {
    expect(hasExplicitListUrlParams(new URLSearchParams(""))).toBe(false);
    expect(hasExplicitListUrlParams(new URLSearchParams("foo=bar"))).toBe(false);
    expect(hasExplicitListUrlParams(new URLSearchParams("q=hello"))).toBe(true);
    expect(hasExplicitListUrlParams(new URLSearchParams("view=kanban"))).toBe(true);

    const config = listStateToSavedViewConfig(
      {
        q: "alpha",
        filter: {
          match: "all",
          conditions: [{ field: "title", op: "contains", value: "Test" }],
        },
        sort: [{ field: "total", direction: "desc" }],
        page: 2,
        size: 25,
        archived: "all",
        view: "kanban",
        groupBy: "status",
      },
      ["title", "total"],
    );

    expect(config.columns).toEqual(["title", "total"]);
    expect(config.viewMode).toBe("kanban");
    expect(config.groupBy).toBe("status");

    const params = savedViewConfigToUrlParams(config, SAMPLE_MODEL);
    expect(hasExplicitListUrlParams(params)).toBe(true);

    const decoded = decodeListUrlState(params, SAMPLE_MODEL);
    expect(decoded.q).toBe("alpha");
    expect(decoded.filter.conditions).toEqual([{ field: "title", op: "contains", value: "Test" }]);
    expect(decoded.sort).toEqual([{ field: "total", direction: "desc" }]);
    expect(decoded.size).toBe(25);
    expect(decoded.archived).toBe("all");
    expect(decoded.view).toBe("kanban");
    expect(decoded.groupBy).toBe("status");
  });

  it("V146: en.json and ar.json maintain 100% key and placeholder parity after M15 additions", () => {
    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    const missingInAr = Array.from(enMap.keys()).filter((k) => !arMap.has(k));
    const missingInEn = Array.from(arMap.keys()).filter((k) => !enMap.has(k));

    expect(missingInAr).toEqual([]);
    expect(missingInEn).toEqual([]);

    for (const [key, enPlaceholders] of enMap.entries()) {
      expect(arMap.get(key)).toEqual(enPlaceholders);
    }
  });
});
