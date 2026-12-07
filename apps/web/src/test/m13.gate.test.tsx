import { type CatalogField, type CatalogModel, sanitizeRichTextHtml } from "@erp/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import type { TFunction } from "i18next";
import { describe, expect, it, vi } from "vitest";
import { FIELD_WIDGETS } from "@/features/records/field-widgets";
import {
  getAllowedWidgetsForType,
  getFieldStyleClasses,
  resolveFormLayout,
} from "@/features/records/form-layout-helpers";
import {
  buildQuickCreateDefaults,
  canQuickCreateTarget,
} from "@/features/records/RelationQuickCreateModal";
import { RichTextEditorWidget } from "@/features/records/RichTextEditorWidget";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

const mockT = ((key: string) => key) as unknown as TFunction;

function makeField(overrides: Partial<CatalogField> & { apiName: string }): CatalogField {
  return {
    label: overrides.apiName,
    type: "text",
    required: false,
    unique: false,
    position: 1,
    config: {},
    ...overrides,
  };
}

function makeModel(overrides: Partial<CatalogModel> = {}): CatalogModel {
  return {
    apiName: "ticket",
    label: "Ticket",
    scope: "company",
    revision: 1,
    displayField: "title",
    defaultColumns: null,
    softDelete: false,
    formLayout: null,
    permissions: { read: true, create: true, update: true, delete: true },
    fields: [
      makeField({ apiName: "title", label: "Title", position: 1 }),
      makeField({ apiName: "notes", label: "Notes", position: 2 }),
      makeField({ apiName: "status", label: "Status", type: "select", position: 3 }),
      makeField({ apiName: "extra", label: "Extra", position: 4 }),
    ],
    ...overrides,
  };
}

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

describe("M13 Form Layout Engine, Richer Widgets & Styling (V133–V138)", () => {
  it("V133: sanitizeRichTextHtml strips XSS vectors while preserving safe HTML tags and enforcing rel=noopener noreferrer on links", () => {
    const dirty = [
      "<p>Hello <strong>World</strong></p>",
      '<script>alert("xss")</script>',
      '<iframe src="https://evil.com"></iframe>',
      '<p onclick="alert(1)">Safe text</p>',
      '<a href="javascript:alert(1)">Bad link</a>',
      '<a href="https://example.com" onclick="evil()">Good link</a>',
      "<!-- hidden comment -->",
    ].join("");

    const clean = sanitizeRichTextHtml(dirty);
    expect(clean).toContain("<p>Hello <strong>World</strong></p>");
    expect(clean).toContain("<p>Safe text</p>");
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<iframe");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("javascript:");
    expect(clean).not.toContain("hidden comment");
    expect(clean).toContain(
      '<a href="https://example.com" rel="noopener noreferrer" target="_blank">Good link</a>',
    );
    expect(clean).toContain('<a rel="noopener noreferrer" target="_blank">Bad link</a>');
  });

  it("V134: resolveFormLayout resolves header/sections/tabs, appends unplaced fields into Other fields, and falls back cleanly when formLayout is absent", () => {
    const fallback = resolveFormLayout(makeModel({ formLayout: null }));
    expect(fallback.hasCustomLayout).toBe(false);
    expect(fallback.otherFields.map((f) => f.apiName)).toEqual([
      "title",
      "notes",
      "status",
      "extra",
    ]);

    const custom = resolveFormLayout(
      makeModel({
        formLayout: {
          headerFields: ["title"],
          sections: [{ id: "sec_1", title: "Details", collapsed: true, fields: ["notes"] }],
          tabs: [{ id: "tab_1", title: "Workflow", fields: ["status"] }],
        },
      }),
    );
    expect(custom.hasCustomLayout).toBe(true);
    expect(custom.headerFields.map((f) => f.apiName)).toEqual(["title"]);
    expect(custom.sections).toHaveLength(1);
    expect(custom.sections[0]?.collapsed).toBe(true);
    expect(custom.sections[0]?.fields.map((f) => f.apiName)).toEqual(["notes"]);
    expect(custom.tabs[0]?.fields.map((f) => f.apiName)).toEqual(["status"]);
    expect(custom.otherFields.map((f) => f.apiName)).toEqual(["extra"]);
  });

  it("V135: getAllowedWidgetsForType and getFieldStyleClasses return valid widgets and logical RTL-safe classes for width/height/fontSize presets", () => {
    expect(getAllowedWidgetsForType("text")).toContain("richtext");
    expect(getAllowedWidgetsForType("boolean")).toEqual(["checkbox", "switch"]);
    expect(getAllowedWidgetsForType("select")).toEqual(["select", "radio", "pills", "badge"]);

    const styled = getFieldStyleClasses(
      makeField({
        apiName: "title",
        config: { displayStyle: { width: "full", height: "tall", fontSize: "hero" } },
      }),
    );
    expect(styled.colSpanClass).toBe("lg:col-span-2");
    expect(styled.heightClass).toBe("min-h-36");
    expect(styled.fontSizeClass).toContain("text-2xl");
    expect(styled.colSpanClass).not.toMatch(/\b(ml-|mr-|pl-|pr-|left-|right-)\b/);
  });

  it("V136: RichTextEditorWidget and SwitchWidget/PillsWidget render and update form values accurately", () => {
    const onRichChange = vi.fn();
    render(
      <RichTextEditorWidget
        id="field-notes"
        field={makeField({ apiName: "notes", config: { widget: "richtext" } })}
        value="<p>Initial</p>"
        onChange={onRichChange}
        onBlur={vi.fn()}
        disabled={false}
        hasError={false}
        t={mockT}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "widgets.richtext.bold" }));
    expect(onRichChange).toHaveBeenCalledWith(expect.stringContaining("<strong>"));

    const onSwitchChange = vi.fn();
    const SwitchWidget = FIELD_WIDGETS.boolean;
    render(
      <SwitchWidget
        id="field-active"
        field={makeField({
          apiName: "active",
          type: "boolean",
          config: { widget: "switch" },
        })}
        value="false"
        onChange={onSwitchChange}
        onBlur={vi.fn()}
        disabled={false}
        hasError={false}
        companyCode="default"
        companyId={null}
        t={mockT}
      />,
    );
    fireEvent.click(screen.getByTestId("widget-active"));
    expect(onSwitchChange).toHaveBeenCalledWith("true");

    const onPillChange = vi.fn();
    const PillsWidget = FIELD_WIDGETS.select;
    render(
      <PillsWidget
        id="field-priority"
        field={makeField({
          apiName: "priority",
          type: "select",
          config: {
            widget: "pills",
            options: [
              { value: "low", label: "Low" },
              { value: "high", label: "High" },
            ],
          },
        })}
        value="low"
        onChange={onPillChange}
        onBlur={vi.fn()}
        disabled={false}
        hasError={false}
        companyCode="default"
        companyId={null}
        t={mockT}
      />,
    );
    fireEvent.click(screen.getByTestId("pill-priority-high"));
    expect(onPillChange).toHaveBeenCalledWith("high");
  });

  it("V137: RelationQuickCreateModal helper pre-fills target display field and disables when user lacks create permission", () => {
    const creatableModel = makeModel({
      apiName: "customer",
      displayField: "title",
      permissions: { read: true, create: true, update: false, delete: false },
    });
    const readOnlyModel = makeModel({
      apiName: "customer",
      displayField: "title",
      permissions: { read: true, create: false, update: false, delete: false },
    });

    expect(canQuickCreateTarget(creatableModel)).toBe(true);
    expect(canQuickCreateTarget(readOnlyModel)).toBe(false);
    expect(canQuickCreateTarget(undefined)).toBe(false);

    const defaults = buildQuickCreateDefaults(creatableModel, "  Acme Corp  ");
    expect(defaults.title).toBe("Acme Corp");
  });

  it("V138: en.json and ar.json maintain 100% key and placeholder parity after M13 additions", () => {
    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    expect(Array.from(enMap.keys()).sort()).toEqual(Array.from(arMap.keys()).sort());
    for (const [key, placeholders] of enMap) {
      expect(arMap.get(key)).toEqual(placeholders);
    }
  });
});
