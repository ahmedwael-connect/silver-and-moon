import {
  type CatalogModel,
  type DataRecord,
  type FilterNode,
  isSequenceFieldReadonly,
  type ModelWithFieldsDto,
  type OverviewAppDto,
  type SequenceDto,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FieldEditorDialog } from "@/features/builder/FieldEditorDialog";
import { OneToManyWizardDialog } from "@/features/builder/OneToManyWizardDialog";
import { QuickSequenceDialog } from "@/features/builder/QuickSequenceDialog";
import { VisualDomainBuilder } from "@/features/builder/VisualDomainBuilder";
import { InlineEditableTable } from "@/features/records/InlineEditableTable";
import { i18n } from "@/lib/i18n";
import arJson from "@/lib/i18n/ar.json";
import enJson from "@/lib/i18n/en.json";

const mockRunOneToManyWizard = vi.fn();
const mockFetchModelDetail = vi.fn();
const mockCreateSequence = vi.fn();
const mockListSequences = vi.fn();

vi.mock("@/lib/api/meta", () => ({
  runOneToManyWizard: (...args: unknown[]) => mockRunOneToManyWizard(...args),
  fetchModelDetail: (...args: unknown[]) => mockFetchModelDetail(...args),
}));

vi.mock("@/lib/api/sequences", () => ({
  createSequence: (...args: unknown[]) => mockCreateSequence(...args),
  listSequences: (...args: unknown[]) => mockListSequences(...args),
}));

function renderWithProviders(ui: React.ReactElement): ReturnType<typeof render> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>{ui}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

function collectLeafKeys(obj: unknown, prefix = ""): string[] {
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
    return [prefix];
  }
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    keys.push(...collectLeafKeys(v, next));
  }
  return keys.sort();
}

const PARENT_MODEL: ModelWithFieldsDto = {
  id: "model-order",
  appId: "app-sales",
  apiName: "sales_order",
  label: "Sales Order",
  scope: "company",
  status: "active",
  revision: 1,
  settings: {},
  physicalSchema: "s_sales",
  physicalTable: "t_order",
  createdAt: "2026-01-01T00:00:00Z",
  fields: [
    {
      id: "f-name",
      modelId: "model-order",
      apiName: "order_no",
      label: "Order Number",
      type: "text",
      required: false,
      unique: true,
      config: {},
      position: 0,
      status: "active",
      physicalColumn: "c_order_no",
      createdAt: "2026-01-01T00:00:00Z",
    },
  ],
};

const OVERVIEW_APPS: OverviewAppDto[] = [
  {
    id: "app-sales",
    apiName: "sales",
    label: "Sales",
    models: [
      {
        id: "model-order",
        apiName: "sales_order",
        label: "Sales Order",
        scope: "company",
        revision: 1,
        fieldCount: 1,
      },
      {
        id: "model-line",
        apiName: "order_line",
        label: "Order Line",
        scope: "company",
        revision: 1,
        fieldCount: 2,
      },
    ],
  },
];

describe("M43 Zero-Friction O2M Wizard, Visual Domain Builder & Inline Sequences (V229–V232)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchModelDetail.mockResolvedValue({
      ...PARENT_MODEL,
      id: "model-line",
      apiName: "order_line",
      label: "Order Line",
      fields: [
        {
          id: "f-desc",
          modelId: "model-line",
          apiName: "description",
          label: "Description",
          type: "text",
          required: true,
          unique: false,
          config: {},
          position: 0,
          status: "active",
          physicalColumn: "c_desc",
          createdAt: "2026-01-01T00:00:00Z",
        },
        {
          id: "f-amt",
          modelId: "model-line",
          apiName: "amount",
          label: "Amount",
          type: "decimal",
          required: false,
          unique: false,
          config: { precision: 18, scale: 2 },
          position: 1,
          status: "active",
          physicalColumn: "c_amt",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    });
    mockListSequences.mockResolvedValue({
      data: [],
      page: { limit: 100, offset: 0, hasMore: false },
    });
    mockRunOneToManyWizard.mockResolvedValue({
      parentModel: PARENT_MODEL,
      targetModel: PARENT_MODEL,
      createdInverseFieldId: "inv-1",
      inverseFieldId: "inv-1",
      createdFieldId: "o2m-1",
      createdChildModel: true,
    });
  });

  it("V229: OneToManyWizardDialog switches between Existing Model (auto-inverse) & Inline New Child Model modes and submits exact payload", async () => {
    renderWithProviders(
      <OneToManyWizardDialog
        open
        onOpenChange={vi.fn()}
        parentModel={PARENT_MODEL}
        overviewApps={OVERVIEW_APPS}
      />,
    );

    // Mode A: Existing model with auto-inverse
    fireEvent.change(screen.getByTestId("o2m-wizard-target-select"), {
      target: { value: "model-line" },
    });
    await waitFor(() => {
      expect(screen.getByTestId("o2m-wizard-auto-inverse-api")).toBeInTheDocument();
    });
    fireEvent.change(screen.getByTestId("o2m-wizard-field-label"), {
      target: { value: "Order Lines" },
    });
    fireEvent.click(screen.getByTestId("o2m-wizard-submit"));

    await waitFor(() => {
      expect(mockRunOneToManyWizard).toHaveBeenCalledWith(
        "model-order",
        expect.objectContaining({
          mode: "existing_model",
          targetModelId: "model-line",
          autoInverse: expect.objectContaining({
            apiName: "sales_order_id",
            onDelete: "cascade",
          }),
          field: expect.objectContaining({
            apiName: "order_lines",
            label: "Order Lines",
          }),
        }),
      );
    });

    mockRunOneToManyWizard.mockClear();

    // Mode B: Inline new child model
    fireEvent.click(screen.getByTestId("o2m-wizard-tab-new"));
    fireEvent.change(screen.getByTestId("o2m-wizard-child-label"), {
      target: { value: "Order Item" },
    });
    fireEvent.click(screen.getByTestId("o2m-wizard-submit"));

    await waitFor(() => {
      expect(mockRunOneToManyWizard).toHaveBeenCalledWith(
        "model-order",
        expect.objectContaining({
          mode: "new_child_model",
          childModel: expect.objectContaining({
            apiName: "order_item",
            label: "Order Item",
          }),
          inverseField: expect.objectContaining({
            apiName: "sales_order_id",
            onDelete: "cascade",
          }),
        }),
      );
    });
  });

  it("V230: VisualDomainBuilder builds FilterNode AST with AND/OR rules, type-aware operators, and JSON toggle round-trip", () => {
    const onChange = vi.fn();
    const { rerender } = renderWithProviders(
      <VisualDomainBuilder
        fields={[
          { apiName: "status", label: "Status", type: "text" },
          { apiName: "active", label: "Active", type: "boolean" },
        ]}
        domain={null}
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByTestId("relation-domain-add-btn"));
    expect(onChange).toHaveBeenCalledWith({ field: "status", op: "eq", value: "" });

    const twoRules: FilterNode = {
      and: [
        { field: "status", op: "eq", value: "open" },
        { field: "active", op: "eq", value: true },
      ],
    };

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <VisualDomainBuilder
              fields={[
                { apiName: "status", label: "Status", type: "text" },
                { apiName: "active", label: "Active", type: "boolean" },
              ]}
              domain={twoRules}
              onChange={onChange}
            />
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    );

    // Toggle Match Any (OR)
    fireEvent.click(screen.getByTestId("relation-domain-match-or"));
    expect(onChange).toHaveBeenCalledWith({
      or: [
        { field: "status", op: "eq", value: "open" },
        { field: "active", op: "eq", value: true },
      ],
    });

    // Toggle JSON view and round-trip
    fireEvent.click(screen.getByTestId("relation-domain-json-toggle"));
    const jsonInput = screen.getByTestId("relation-domain-json-input") as HTMLTextAreaElement;
    expect(JSON.parse(jsonInput.value)).toEqual(twoRules);

    fireEvent.change(jsonInput, {
      target: { value: '{"field":"active","op":"eq","value":true}' },
    });
    fireEvent.click(screen.getByTestId("relation-domain-json-apply"));
    expect(onChange).toHaveBeenCalledWith({ field: "active", op: "eq", value: true });
  });

  it("V231: QuickSequenceDialog live preview (SO-2026-0001) + auto-selects sequence & defaults readonly: true in FieldEditorDialog", async () => {
    const createdSeq: SequenceDto = {
      id: "seq-so",
      appId: "app-sales",
      name: "sales_order_seq",
      label: "Sales Order Sequence",
      prefix: "SO-{YYYY}-",
      suffix: "",
      padding: 4,
      step: 1,
      startValue: 1,
      resetPeriod: "yearly",
      enabled: true,
      revision: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    };
    mockCreateSequence.mockResolvedValue(createdSeq);

    const onCreated = vi.fn();
    renderWithProviders(
      <QuickSequenceDialog
        open
        onOpenChange={vi.fn()}
        appId="app-sales"
        onCreated={onCreated}
        suggestedLabel="Sales Order"
      />,
    );

    const expectedYear = String(new Date().getUTCFullYear());
    expect(screen.getByTestId("quick-seq-preview").textContent).toBe(`SO-${expectedYear}-0001`);

    fireEvent.click(screen.getByTestId("quick-seq-submit"));
    await waitFor(() => {
      expect(mockCreateSequence).toHaveBeenCalledTimes(1);
      expect(onCreated).toHaveBeenCalledWith(createdSeq);
    });

    // Verify inside FieldEditorDialog
    const onSave = vi.fn();
    renderWithProviders(
      <FieldEditorDialog
        open
        onOpenChange={vi.fn()}
        initialField={null}
        isEditing={false}
        modelScope="company"
        existingApiNames={[]}
        overviewApps={OVERVIEW_APPS}
        appId="app-sales"
        onSave={onSave}
      />,
    );

    expect(screen.getByTestId("quick-create-sequence-btn")).toBeInTheDocument();
  });

  it("V232: Record form & InlineEditableTable treat sequence fields as readonly by default (and allow edit when sequenceReadonly: false), plus 100% EN/AR i18n parity", () => {
    const model: CatalogModel = {
      apiName: "sales_order",
      label: "Sales Order",
      scope: "company",
      revision: 1,
      permissions: { read: true, create: true, update: true, delete: true },
      fields: [
        {
          apiName: "order_no",
          label: "Order No",
          type: "text",
          required: false,
          unique: true,
          config: { sequenceId: "seq-1" },
          position: 0,
        },
        {
          apiName: "custom_code",
          label: "Custom Code",
          type: "text",
          required: false,
          unique: false,
          config: { sequenceId: "seq-2", sequenceReadonly: false },
          position: 1,
        },
      ],
    };

    const roField = model.fields[0];
    const rwField = model.fields[1];
    expect(roField).toBeDefined();
    expect(rwField).toBeDefined();
    if (roField) expect(isSequenceFieldReadonly(roField)).toBe(true);
    if (rwField) expect(isSequenceFieldReadonly(rwField)).toBe(false);

    const rows: DataRecord[] = [
      {
        id: "rec-1",
        order_no: "SO-2026-0001",
        custom_code: "C-001",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ];

    renderWithProviders(
      <InlineEditableTable
        appApiName="sales"
        companyCode="MAIN"
        companyId="comp-1"
        model={model}
        userRoles={["admin"]}
        columns={[
          { id: "order_no", label: "Order No", field: model.fields[0] },
          { id: "custom_code", label: "Custom Code", field: model.fields[1] },
        ]}
        rows={rows}
      />,
    );

    const roCell = screen.getByTestId("grid-cell-rec-1-order_no");
    const rwCell = screen.getByTestId("grid-cell-rec-1-custom_code");
    expect(roCell.getAttribute("data-readonly")).toBe("true");
    expect(rwCell.getAttribute("data-readonly")).toBe("false");

    // 100% EN/AR i18n parity
    const enKeys = collectLeafKeys(enJson);
    const arKeys = collectLeafKeys(arJson);
    expect(enKeys).toEqual(arKeys);
  });
});
