import type { CatalogModel, ModelWithFieldsDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { I18nextProvider } from "react-i18next";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeEditFieldPatch,
  draftToDesiredSpec,
  type EditOperation,
  fieldDtoToDraftField,
  summarizeOperations,
} from "@/features/builder/edit-operations";
import { FieldEditorDialog } from "@/features/builder/FieldEditorDialog";
import { CompanyProvider } from "@/features/companies/CompanyContext";
import { OneToManyTableWidget } from "@/features/records/OneToManyTableWidget";
import { UnsavedChangesProvider } from "@/features/records/UnsavedChangesContext";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import { RecordFormPage } from "@/routes/record-form";

const mockCreateRecord = vi.fn();
const mockFetchRecord = vi.fn();
const mockUpdateRecord = vi.fn();
const mockDeleteRecord = vi.fn();
const mockRestoreRecord = vi.fn();
const mockFetchRelationOptions = vi.fn();
const mockResolveRelatedFields = vi.fn();
const mockUseCatalog = vi.fn();

vi.mock("@/features/auth/DeveloperModeContext", () => ({
  useDeveloperMode: () => ({ devMode: false, canToggleDevMode: false, setDevMode: vi.fn() }),
}));

vi.mock("@/features/catalog/useCatalog", () => ({
  useCatalog: (...args: unknown[]) => mockUseCatalog(...args),
}));

vi.mock("@/lib/api/data", () => ({
  createRecord: (...args: unknown[]) => mockCreateRecord(...args),
  fetchRecord: (...args: unknown[]) => mockFetchRecord(...args),
  updateRecord: (...args: unknown[]) => mockUpdateRecord(...args),
  deleteRecord: (...args: unknown[]) => mockDeleteRecord(...args),
  restoreRecord: (...args: unknown[]) => mockRestoreRecord(...args),
  fetchRelationOptions: (...args: unknown[]) => mockFetchRelationOptions(...args),
  resolveRelatedFields: (...args: unknown[]) => mockResolveRelatedFields(...args),
}));

vi.mock("@/lib/api/doc-conversions", () => ({
  listRuntimeDocConversions: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/api/ledger", () => ({
  getRecordReversalStatus: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/api/actions", () => ({
  triggerFieldChange: vi.fn(),
  triggerOnLoad: vi.fn(),
}));

const PRODUCT_MODEL: CatalogModel = {
  apiName: "product",
  label: "Product",
  scope: "company",
  revision: 1,
  displayField: "name",
  permissions: { read: true, create: true, update: true, delete: true },
  fields: [
    {
      apiName: "name",
      label: "Name",
      type: "text",
      required: true,
      unique: false,
      position: 0,
      config: {},
    },
  ],
};

const ORDER_LINE_MODEL: CatalogModel = {
  apiName: "sales_order_line",
  label: "Sales Order Lines",
  scope: "company",
  revision: 1,
  displayField: "description",
  permissions: { read: true, create: true, update: true, delete: true },
  fields: [
    {
      apiName: "order_id",
      label: "Order",
      type: "many_to_one",
      required: true,
      unique: false,
      position: 0,
      config: {},
      relation: {
        app: "sales",
        model: "sales_order",
        targetReadable: true,
      },
    },
    {
      apiName: "catalog_product_id",
      label: "Catalog Product",
      type: "many_to_one",
      required: false,
      unique: false,
      position: 1,
      config: {},
      relation: {
        app: "products",
        model: "product",
        targetReadable: true,
      },
    },
    {
      apiName: "description",
      label: "Description",
      type: "text",
      required: true,
      unique: false,
      position: 2,
      config: {},
    },
    {
      apiName: "quantity",
      label: "Quantity",
      type: "number",
      required: true,
      unique: false,
      position: 3,
      config: { defaultValue: 1 },
      defaultValue: 1,
    },
    {
      apiName: "unit_price",
      label: "Unit Price",
      type: "decimal",
      required: true,
      unique: false,
      position: 4,
      config: { precision: 12, scale: 2, widget: "currency" },
    },
    {
      apiName: "discount_pct",
      label: "Discount (%)",
      type: "decimal",
      required: false,
      unique: false,
      position: 5,
      config: { defaultValue: "0.00", precision: 6, scale: 2, widget: "percentage" },
      defaultValue: "0.00",
    },
    {
      apiName: "line_total",
      label: "Line Total",
      type: "decimal",
      required: false,
      unique: false,
      position: 6,
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
        formula: "round(quantity * unit_price * (1 - discount_pct / 100), 2)",
      },
      defaultValue: "0.00",
    },
  ],
};

const SALES_ORDER_MODEL: CatalogModel = {
  apiName: "sales_order",
  label: "Sales Orders",
  scope: "company",
  revision: 1,
  displayField: "title",
  permissions: { read: true, create: true, update: true, delete: true },
  formLayout: {
    headerFields: ["title"],
    sections: [],
    tabs: [
      { id: "order_lines", title: "Order Lines", fields: ["order_lines", "lines_total"] },
      { id: "other_info", title: "Other Information", fields: ["notes"] },
    ],
  },
  fields: [
    {
      apiName: "title",
      label: "Order Title",
      type: "text",
      required: true,
      unique: false,
      position: 0,
      config: {},
    },
    {
      apiName: "order_lines",
      label: "Order Lines",
      type: "one_to_many",
      required: false,
      unique: false,
      position: 1,
      config: {
        allowLinkExisting: false,
        allowCreateNew: true,
        allowReassign: false,
        columns: [
          "catalog_product_id",
          "description",
          "quantity",
          "unit_price",
          "discount_pct",
          "line_total",
        ],
        sumColumns: ["line_total"],
      },
      relation: {
        app: "sales",
        model: "sales_order_line",
        kind: "one_to_many",
        targetReadable: true,
        inverseField: "order_id",
        columns: [
          "catalog_product_id",
          "description",
          "quantity",
          "unit_price",
          "discount_pct",
          "line_total",
        ],
        sumColumns: ["line_total"],
      },
    },
    {
      apiName: "lines_total",
      label: "Lines Total",
      type: "decimal",
      required: false,
      unique: false,
      position: 2,
      config: {
        defaultValue: "0.00",
        precision: 14,
        scale: 2,
        widget: "currency",
        formula: "sumLines(order_lines, line_total)",
      },
      defaultValue: "0.00",
    },
    {
      apiName: "notes",
      label: "Notes",
      type: "text",
      required: false,
      unique: false,
      position: 3,
      config: {},
    },
  ],
};

function renderWithQueryAndI18n(ui: React.ReactElement): ReturnType<typeof render> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
    </QueryClientProvider>,
  );
}

describe("M83 — O2M draft lines, tab preservation, formula save & widget i18n", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("en");
  });

  afterEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("V344: RecordForm on /new preserves unsaved O2M draft lines across tab switches and submits _draftLines", async () => {
    mockUseCatalog.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        apps: [
          {
            apiName: "sales",
            label: "Sales",
            models: [SALES_ORDER_MODEL, ORDER_LINE_MODEL],
            customViews: [],
          },
          {
            apiName: "products",
            label: "Products",
            models: [PRODUCT_MODEL],
            customViews: [],
          },
        ],
      },
      refetch: vi.fn(),
    });
    mockCreateRecord.mockResolvedValue({
      data: { id: "11111111-1111-4111-8111-111111111111", title: "SO-Draft" },
    });

    const router = createMemoryRouter(
      [
        {
          path: "/c/:companyCode/apps/:app/:model/new",
          element: (
            <UnsavedChangesProvider>
              <CompanyProvider
                company={{
                  id: "00000000-0000-4000-8000-000000000001",
                  code: "default",
                  name: "Default",
                  isDefault: true,
                }}
                memberships={[
                  {
                    id: "00000000-0000-4000-8000-000000000001",
                    code: "default",
                    name: "Default",
                    isDefault: true,
                  },
                ]}
              >
                <RecordFormPage />
              </CompanyProvider>
            </UnsavedChangesProvider>
          ),
        },
        { path: "/c/:companyCode/apps/:app/:model/:id", element: <div data-testid="saved-page" /> },
      ],
      { initialEntries: ["/c/default/apps/sales/sales_order/new"] },
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Order Title/i), { target: { value: "SO-Draft" } });

    // Add a draft order line and populate fields
    fireEvent.click(screen.getByTestId("o2m-add-order_lines"));
    fireEvent.change(screen.getByTestId("o2m-cell-order_lines-0-description"), {
      target: { value: "Widget A" },
    });
    fireEvent.change(screen.getByTestId("o2m-cell-order_lines-0-quantity"), {
      target: { value: "4" },
    });
    fireEvent.change(screen.getByTestId("o2m-cell-order_lines-0-unit_price"), {
      target: { value: "25000.00" },
    });
    fireEvent.change(screen.getByTestId("o2m-cell-order_lines-0-discount_pct"), {
      target: { value: "10" },
    });

    // Switch to Other Information tab and back to Order Lines
    fireEvent.click(screen.getByTestId("form-tab-other_info"));
    expect(screen.getByTestId("form-tab-other_info")).toHaveAttribute("aria-selected", "true");
    fireEvent.change(screen.getByLabelText(/Notes/i), { target: { value: "Keep draft lines" } });

    fireEvent.click(screen.getByTestId("form-tab-order_lines"));
    expect(screen.getByTestId("o2m-cell-order_lines-0-description")).toHaveValue("Widget A");
    expect(screen.getByTestId("o2m-cell-order_lines-0-line_total")).toHaveValue("90000.00");

    // Submit the new record and verify _draftLines is included without formula fields
    fireEvent.click(screen.getByTestId("save-record-btn"));

    await waitFor(() => {
      expect(mockCreateRecord).toHaveBeenCalledTimes(1);
    });

    const callArg = mockCreateRecord.mock.calls[0]?.[0] as {
      payload: Record<string, unknown>;
    };
    expect(callArg.payload.title).toBe("SO-Draft");
    expect(callArg.payload.notes).toBe("Keep draft lines");
    expect(callArg.payload.order_lines).toBeUndefined();
    expect(callArg.payload._draftLines).toEqual({
      order_lines: [
        {
          description: "Widget A",
          quantity: 4,
          unit_price: "25000.00",
          discount_pct: "10",
        },
      ],
    });
  });

  it("V345: edit-operations detects formula and uiConditions edits and serializes them into desiredSpec", () => {
    const baseModel: ModelWithFieldsDto = {
      id: "m-line",
      appId: "app-sales",
      apiName: "sales_order_line",
      label: "Sales Order Lines",
      scope: "company",
      status: "active",
      revision: 1,
      settings: {},
      physicalSchema: "s_sales",
      physicalTable: "t_line",
      createdAt: "2026-01-01T00:00:00Z",
      fields: [
        {
          id: "f-line-total",
          modelId: "m-line",
          apiName: "line_total",
          label: "Line Total",
          type: "decimal",
          required: false,
          unique: false,
          config: { precision: 14, scale: 2, formula: "round(quantity * unit_price, 2)" },
          position: 0,
          status: "active",
          physicalColumn: "c_line_total",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    };

    const originalField = baseModel.fields[0];
    if (!originalField) {
      throw new Error("Expected originalField to be defined");
    }
    const originalDraft = fieldDtoToDraftField(originalField);
    const updatedDraft = {
      ...originalDraft,
      formula: "round(quantity * unit_price * (1 - discount_pct / 100), 2)",
      uiConditions: {
        readonlyWhen: {
          field: "status",
          op: "eq" as const,
          value: "confirmed",
        },
      },
    };

    const patch = computeEditFieldPatch(originalDraft, updatedDraft);
    expect(patch.formula).toBe("round(quantity * unit_price * (1 - discount_pct / 100), 2)");
    expect(patch.uiConditions).toEqual({
      readonlyWhen: {
        field: "status",
        op: "eq",
        value: "confirmed",
      },
    });

    const ops: EditOperation[] = [
      { id: "op-1", kind: "edit_field", fieldId: originalField.id, patch },
    ];
    const summary = summarizeOperations(baseModel, ops);
    expect(summary.changedCount).toBe(1);
    expect(summary.items[0]?.changedProps).toEqual(
      expect.arrayContaining(["formula", "uiConditions"]),
    );

    const desired = draftToDesiredSpec(baseModel, ops);
    if ("archive" in desired && desired.archive) {
      throw new Error("Expected non-archived desired spec");
    }
    const specField = desired.fields[0];
    expect(specField?.config?.formula).toBe(
      "round(quantity * unit_price * (1 - discount_pct / 100), 2)",
    );
    expect(specField?.config?.uiConditions).toEqual({
      readonlyWhen: {
        field: "status",
        op: "eq",
        value: "confirmed",
      },
    });

    // Clearing formula and uiConditions must also produce a pending change and omit them from config
    const clearedDraft = {
      ...updatedDraft,
      formula: undefined,
      uiConditions: null,
    };
    const clearPatch = computeEditFieldPatch(fieldDtoToDraftField(originalField), clearedDraft);
    expect("formula" in clearPatch).toBe(true);
    expect("uiConditions" in clearPatch).toBe(false);

    const clearFromUpdatedPatch = computeEditFieldPatch(updatedDraft, clearedDraft);
    expect("formula" in clearFromUpdatedPatch).toBe(true);
    expect("uiConditions" in clearFromUpdatedPatch).toBe(true);

    const clearedDesired = draftToDesiredSpec(baseModel, [
      { id: "op-2", kind: "edit_field", fieldId: originalField.id, patch: clearPatch },
    ]);
    if ("archive" in clearedDesired && clearedDesired.archive) {
      throw new Error("Expected non-archived cleared desired spec");
    }
    expect(clearedDesired.fields[0]?.config?.formula).toBeUndefined();
    expect(clearedDesired.fields[0]?.config?.uiConditions).toBeUndefined();
  });

  it("V346: FieldEditorDialog renders translated percentage and rating widget labels in EN and AR", async () => {
    expect(en.builder.fieldEditor.appearance.widgets.percentage).toBe("Percentage");
    expect(ar.builder.fieldEditor.appearance.widgets.percentage).toBe("نسبة مئوية");
    expect(en.builder.fieldEditor.appearance.widgets.rating).toBe("Rating");
    expect(ar.builder.fieldEditor.appearance.widgets.rating).toBe("تقييم");

    const { rerender } = renderWithQueryAndI18n(
      <FieldEditorDialog
        open={true}
        onOpenChange={() => {}}
        initialField={{
          clientKey: "f-disc",
          label: "Discount",
          apiName: "discount_pct",
          apiNameTouched: true,
          type: "decimal",
          required: false,
          unique: false,
          decimalPrecision: 6,
          decimalScale: 2,
          selectOptions: [{ value: "", label: "" }],
          targetModelId: "",
          onDelete: "restrict",
          widget: "percentage",
        }}
        isEditing={true}
        modelScope="company"
        existingApiNames={[]}
        overviewApps={[]}
        appId="app-sales"
        currentModelId="m-order"
        onSave={() => {}}
      />,
    );

    const widgetSelect = screen.getByTestId("field-editor-widget");
    expect(widgetSelect).toHaveTextContent("Percentage");
    expect(widgetSelect).not.toHaveTextContent("builder.fieldEditor.appearance.widgets.percentage");

    await act(async () => {
      await i18n.changeLanguage("ar");
    });
    rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <I18nextProvider i18n={i18n}>
          <FieldEditorDialog
            open={true}
            onOpenChange={() => {}}
            initialField={{
              clientKey: "f-rating",
              label: "Rating",
              apiName: "rating",
              apiNameTouched: true,
              type: "number",
              required: false,
              unique: false,
              decimalPrecision: 18,
              decimalScale: 2,
              selectOptions: [{ value: "", label: "" }],
              targetModelId: "",
              onDelete: "restrict",
              widget: "rating",
            }}
            isEditing={true}
            modelScope="company"
            existingApiNames={[]}
            overviewApps={[]}
            appId="app-sales"
            currentModelId="m-order"
            onSave={() => {}}
          />
        </I18nextProvider>
      </QueryClientProvider>,
    );

    const arSelect = screen.getByTestId("field-editor-widget");
    expect(arSelect).toHaveTextContent("تقييم");
    expect(arSelect).not.toHaveTextContent("builder.fieldEditor.appearance.widgets.rating");
  });

  it("V347: OneToManyTableWidget exposes catalog_product_id and discount_pct columns and computes discounted line_total live", () => {
    const orderLinesField = SALES_ORDER_MODEL.fields.find((f) => f.apiName === "order_lines");
    if (!orderLinesField) {
      throw new Error("Expected order_lines field to be defined");
    }
    const targetField = orderLinesField;

    function Harness(): React.ReactElement {
      const [val, setVal] = useState("");
      return (
        <OneToManyTableWidget
          id="field-order_lines"
          field={targetField}
          value={val}
          onChange={setVal}
          onBlur={() => {}}
          disabled={false}
          hasError={false}
          companyCode="default"
          companyId={null}
          resolveTargetModel={(app, model) => {
            if (app === "sales" && model === "sales_order_line") return ORDER_LINE_MODEL;
            if (app === "products" && model === "product") return PRODUCT_MODEL;
            return undefined;
          }}
          parentApp="sales"
          parentModel="sales_order"
          t={i18n.t.bind(i18n)}
        />
      );
    }

    renderWithQueryAndI18n(<Harness />);

    expect(screen.getByRole("columnheader", { name: "Catalog Product" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Discount (%)" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Line Total" })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("o2m-add-order_lines"));
    fireEvent.change(screen.getByTestId("o2m-cell-order_lines-0-quantity"), {
      target: { value: "4" },
    });
    fireEvent.change(screen.getByTestId("o2m-cell-order_lines-0-unit_price"), {
      target: { value: "25000.00" },
    });
    fireEvent.change(screen.getByTestId("o2m-cell-order_lines-0-discount_pct"), {
      target: { value: "10" },
    });

    expect(screen.getByTestId("o2m-cell-order_lines-0-line_total")).toHaveValue("90000.00");
    expect(screen.getByTestId("o2m-sum-order_lines-line_total")).toHaveTextContent("90000.00");
  });
});
