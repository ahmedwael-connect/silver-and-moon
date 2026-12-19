import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TFunction } from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyDraftField } from "@/features/builder/draft";
import { fieldDtoToDraftField } from "@/features/builder/edit-operations";
import { FieldEditorDialog } from "@/features/builder/FieldEditorDialog";
import { ModelRecordRulesCard } from "@/features/builder/ModelRecordRulesCard";
import * as recordRulesApi from "@/lib/api/record-rules";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

const mockT = ((key: string, opts?: Record<string, unknown>) => {
  if (opts && "defaultValue" in opts && typeof opts.defaultValue === "string") {
    return `${key}:${opts.defaultValue}`;
  }
  return key;
}) as unknown as TFunction;

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: mockT,
    i18n: { language: "en", changeLanguage: vi.fn() },
  }),
}));

function flattenKeysWithPlaceholders(
  obj: Record<string, unknown>,
  prefix = "",
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      const matches = [...v.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] ?? "").sort();
      result.set(key, matches);
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [subK, subV] of flattenKeysWithPlaceholders(v as Record<string, unknown>, key)) {
        result.set(subK, subV);
      }
    }
  }
  return result;
}

describe("M32 Record Rules & Field ACL Web Gate (V185–V188)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("V185: ModelRecordRulesCard lists existing rules and creates a new rule via API client", async () => {
    const listSpy = vi.spyOn(recordRulesApi, "listModelRecordRules").mockResolvedValue({
      data: [
        {
          id: "rr_1",
          appId: "a_1",
          modelId: "m_1",
          name: "own_only",
          description: null,
          role: "sales",
          domain: { field: "createdBy", op: "eq", value: "$user.id" },
          permRead: true,
          permUpdate: false,
          permDelete: false,
          active: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    });
    const createSpy = vi.spyOn(recordRulesApi, "createModelRecordRule").mockResolvedValue({
      id: "rr_2",
      appId: "a_1",
      modelId: "m_1",
      name: "public_only",
      description: null,
      role: null,
      domain: { field: "status", op: "eq", value: "public" },
      permRead: true,
      permUpdate: false,
      permDelete: false,
      active: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ModelRecordRulesCard modelId="m_1" />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("record-rule-row-own_only")).toBeInTheDocument();
    });
    expect(listSpy).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByTestId("record-rule-name-input"), {
      target: { value: "public_only" },
    });
    fireEvent.change(screen.getByTestId("record-rule-domain-input"), {
      target: { value: JSON.stringify({ field: "status", op: "eq", value: "public" }) },
    });
    fireEvent.click(screen.getByTestId("record-rule-submit"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith("m_1", {
        name: "public_only",
        role: null,
        domain: { field: "status", op: "eq", value: "public" },
        permRead: true,
        permUpdate: false,
        permDelete: false,
        active: true,
      });
    });
  });

  it("V186: ModelRecordRulesCard rejects invalid JSON domain without calling API", async () => {
    vi.spyOn(recordRulesApi, "listModelRecordRules").mockResolvedValue({ data: [] });
    const createSpy = vi.spyOn(recordRulesApi, "createModelRecordRule");

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ModelRecordRulesCard modelId="m_1" />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByTestId("record-rule-name-input"), {
      target: { value: "broken_rule" },
    });
    fireEvent.change(screen.getByTestId("record-rule-domain-input"), {
      target: { value: "{not json" },
    });
    fireEvent.click(screen.getByTestId("record-rule-submit"));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("builder.recordRules.errors.invalidJson");
    });
    expect(createSpy).not.toHaveBeenCalled();
  });

  it("V187: FieldEditorDialog edits readableRoles and writableRoles and preserves them in fieldDtoToDraftField", async () => {
    const roundTripped = fieldDtoToDraftField({
      id: "f_1",
      modelId: "m_1",
      apiName: "salary",
      label: "Salary",
      type: "number",
      required: false,
      unique: false,
      config: {},
      position: 1,
      status: "active",
      physicalColumn: "f_1",
      readableRoles: ["hr"],
      writableRoles: ["hr", "cfo"],
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect(roundTripped.readableRoles).toEqual(["hr"]);
    expect(roundTripped.writableRoles).toEqual(["hr", "cfo"]);

    const onSave = vi.fn();
    const initial = createEmptyDraftField("f_new", "text");
    initial.label = "Secret";
    initial.apiName = "secret";
    initial.apiNameTouched = true;

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <FieldEditorDialog
          open
          onOpenChange={vi.fn()}
          initialField={initial}
          isEditing={false}
          modelScope="company"
          existingApiNames={[]}
          overviewApps={[]}
          hideDefaultsAndSequences
          onSave={onSave}
        />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByTestId("field-editor-readable-roles"), {
      target: { value: "hr, finance" },
    });
    fireEvent.change(screen.getByTestId("field-editor-writable-roles"), {
      target: { value: "hr" },
    });
    fireEvent.click(screen.getByTestId("field-editor-save"));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    const saved = onSave.mock.calls[0]?.[0] as {
      readableRoles?: string[] | null;
      writableRoles?: string[] | null;
    };
    expect(saved.readableRoles).toEqual(["hr", "finance"]);
    expect(saved.writableRoles).toEqual(["hr"]);
  });

  it("V188: en.json and ar.json keep 100% key and placeholder parity including M32 keys", () => {
    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    expect(enMap.has("builder.recordRules.title")).toBe(true);
    expect(enMap.has("builder.fieldAcl.readableRolesLabel")).toBe(true);
    expect(enMap.has("errors.FIELD_ACCESS_DENIED")).toBe(true);
    expect(enMap.has("errors.RECORD_RULE_NOT_FOUND")).toBe(true);

    expect([...enMap.keys()].sort()).toEqual([...arMap.keys()].sort());
    for (const [k, enPh] of enMap.entries()) {
      expect(arMap.get(k)).toEqual(enPh);
    }
  });
});
