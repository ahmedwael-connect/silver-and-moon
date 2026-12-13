import { type CatalogField, type CatalogModel, ERROR_CODES } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  applyDynamicOverrideToField,
  getDynamicDomainFromField,
  getStaticDomainFromField,
} from "@/features/records/dynamic-overrides";
import { OneToManyTableWidget } from "@/features/records/OneToManyTableWidget";
import { buildOneToManyDiff, type OneToManyRowState } from "@/features/records/relations-helpers";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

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

const dummyT = ((key: string) => key) as unknown as Parameters<typeof OneToManyTableWidget>[0]["t"];

describe("M22 Dynamic Relations — Web Unit Gate (V159–V162)", () => {
  it("V159: buildOneToManyDiff emits link, unlink, create, update, and delete cleanly", () => {
    const editableFields: CatalogField[] = [
      {
        apiName: "title",
        label: "Title",
        type: "text",
        required: true,
        unique: false,
        position: 0,
        config: {},
      },
    ];
    const rows: OneToManyRowState[] = [
      {
        localKey: "linked_1",
        id: "11111111-1111-4111-8111-111111111111",
        data: { title: "Existing Orphan" },
        originalData: { title: "Existing Orphan" },
        linked: true,
      },
      {
        localKey: "unlinked_1",
        id: "22222222-2222-4222-8222-222222222222",
        data: { title: "Old Child" },
        originalData: { title: "Old Child" },
        unlinked: true,
      },
      {
        localKey: "deleted_1",
        id: "33333333-3333-4333-8333-333333333333",
        data: { title: "Deleted Child" },
        originalData: { title: "Deleted Child" },
        deleted: true,
      },
      {
        localKey: "new_1",
        data: { title: "Brand New" },
      },
    ];

    const diff = buildOneToManyDiff(rows, editableFields);
    expect(diff).toEqual({
      link: ["11111111-1111-4111-8111-111111111111"],
      unlink: ["22222222-2222-4222-8222-222222222222"],
      delete: ["33333333-3333-4333-8333-333333333333"],
      create: [{ title: "Brand New" }],
    });
  });

  it("V160: applyDynamicOverrideToField propagates override.domain without overwriting static domain", () => {
    const baseField: CatalogField = {
      apiName: "customer",
      label: "Customer",
      type: "many_to_one",
      required: false,
      unique: false,
      position: 0,
      config: {
        domain: { field: "active", op: "eq", value: true },
      },
    };

    const effective = applyDynamicOverrideToField(baseField, {
      domain: { field: "tier", op: "eq", value: "gold" },
    });

    expect(getStaticDomainFromField(effective)).toEqual({
      field: "active",
      op: "eq",
      value: true,
    });
    expect(getDynamicDomainFromField(effective)).toEqual({
      field: "tier",
      op: "eq",
      value: "gold",
    });

    const cleared = applyDynamicOverrideToField(effective, { domain: null });
    expect(getDynamicDomainFromField(cleared)).toBeNull();
    expect(getStaticDomainFromField(cleared)).toEqual({
      field: "active",
      op: "eq",
      value: true,
    });
  });

  it("V161: OneToManyTableWidget respects allowLinkExisting / allowCreateNew and shows Unlink vs Delete based on inverse FK nullability", () => {
    const makeTargetModel = (inverseRequired: boolean): CatalogModel => ({
      apiName: "task",
      label: "Task",
      scope: "company",
      revision: 1,
      permissions: { read: true, create: true, update: true, delete: true },
      fields: [
        {
          apiName: "title",
          label: "Title",
          type: "text",
          required: true,
          unique: false,
          position: 0,
          config: {},
        },
        {
          apiName: "order",
          label: "Order",
          type: "many_to_one",
          required: inverseRequired,
          unique: false,
          position: 1,
          config: {},
        },
      ],
    });

    const o2mField: CatalogField = {
      apiName: "tasks",
      label: "Tasks",
      type: "one_to_many",
      required: false,
      unique: false,
      position: 0,
      config: { allowLinkExisting: true, allowCreateNew: false },
      relation: {
        app: "crm",
        model: "task",
        targetReadable: true,
        kind: "one_to_many",
        inverseField: "order",
      },
    };

    const existingValue = JSON.stringify([
      { id: "11111111-1111-4111-8111-111111111111", title: "Task 1" },
    ]);

    const qc = new QueryClient();
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <OneToManyTableWidget
          id="field-tasks"
          field={o2mField}
          value={existingValue}
          onChange={() => {}}
          onBlur={() => {}}
          disabled={false}
          hasError={false}
          companyCode="MAIN"
          companyId="comp-1"
          parentApp="crm"
          parentModel="order"
          resolveTargetModel={() => makeTargetModel(false)}
          t={dummyT}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("o2m-select-existing-btn")).toBeTruthy();
    expect(screen.queryByTestId("o2m-add-tasks")).toBeNull();
    expect(screen.getByTestId("o2m-remove-tasks-0").getAttribute("title")).toBe(
      "records.relations.unlink",
    );

    // When inverse FK is required, removal button is Delete instead of Unlink
    rerender(
      <QueryClientProvider client={qc}>
        <OneToManyTableWidget
          id="field-tasks"
          field={{
            ...o2mField,
            config: { allowLinkExisting: false, allowCreateNew: true },
          }}
          value={existingValue}
          onChange={() => {}}
          onBlur={() => {}}
          disabled={false}
          hasError={false}
          companyCode="MAIN"
          companyId="comp-1"
          parentApp="crm"
          parentModel="order"
          resolveTargetModel={() => makeTargetModel(true)}
          t={dummyT}
        />
      </QueryClientProvider>,
    );

    expect(screen.queryByTestId("o2m-select-existing-btn")).toBeNull();
    expect(screen.getByTestId("o2m-add-tasks")).toBeTruthy();
    expect(screen.getByTestId("o2m-remove-tasks-0").getAttribute("title")).toBe(
      "records.relations.delete",
    );
  });

  it("V162: en.json and ar.json have 100% key parity and ERROR_CODES includes M22 error codes", () => {
    expect(ERROR_CODES).toContain("RELATION_DOMAIN_VIOLATION");
    expect(ERROR_CODES).toContain("RELATION_UNLINK_NOT_NULLABLE");

    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    const missingInAr = Array.from(enMap.keys()).filter((k) => !arMap.has(k));
    const extraInAr = Array.from(arMap.keys()).filter((k) => !enMap.has(k));
    expect(missingInAr).toEqual([]);
    expect(extraInAr).toEqual([]);

    for (const [key, enPlaceholders] of enMap.entries()) {
      expect(arMap.get(key)).toEqual(enPlaceholders);
    }
  });
});
