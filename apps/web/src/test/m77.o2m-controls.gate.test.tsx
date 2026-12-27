import type { CatalogField, CatalogModel, ModelWithFieldsDto, OverviewAppDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OneToManyWizardDialog } from "@/features/builder/OneToManyWizardDialog";
import { OneToManyTableWidget } from "@/features/records/OneToManyTableWidget";
import { i18n } from "@/lib/i18n";

const mockRunOneToManyWizard = vi.fn();
const mockFetchModelDetail = vi.fn();
const mockFetchRelationOptions = vi.fn();

vi.mock("@/lib/api/meta", () => ({
  runOneToManyWizard: (...args: unknown[]) => mockRunOneToManyWizard(...args),
  fetchModelDetail: (...args: unknown[]) => mockFetchModelDetail(...args),
}));

vi.mock("@/lib/api/data", () => ({
  fetchRelationOptions: (...args: unknown[]) => mockFetchRelationOptions(...args),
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

const TARGET_MODEL_DETAIL: ModelWithFieldsDto = {
  id: "model-line",
  appId: "app-sales",
  apiName: "order_line",
  label: "Order Line",
  scope: "company",
  status: "active",
  revision: 1,
  settings: {},
  physicalSchema: "s_sales",
  physicalTable: "t_line",
  createdAt: "2026-01-01T00:00:00Z",
  fields: [
    {
      id: "f-desc",
      modelId: "model-line",
      apiName: "description",
      label: "Description",
      type: "text",
      required: false,
      unique: false,
      config: {},
      position: 0,
      status: "active",
      physicalColumn: "c_desc",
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
        fieldCount: 1,
      },
    ],
  },
];

const CHILD_CATALOG_MODEL: CatalogModel = {
  apiName: "order_line",
  label: "Order Line",
  scope: "company",
  revision: 1,
  displayField: "description",
  permissions: { read: true, create: true, update: true, delete: true },
  fields: [
    {
      apiName: "description",
      label: "Description",
      type: "text",
      required: false,
      unique: false,
      config: {},
      position: 0,
    },
    {
      apiName: "sales_order_id",
      label: "Sales Order",
      type: "many_to_one",
      required: false,
      unique: false,
      config: { targetModelId: "model-order", onDelete: "set_null" },
      position: 1,
      relation: {
        app: "sales",
        model: "sales_order",
        targetReadable: true,
      },
    },
  ],
};

const O2M_FIELD_SELECT_ONLY: CatalogField = {
  apiName: "order_lines",
  label: "Order Lines",
  type: "one_to_many",
  required: false,
  unique: false,
  config: {
    allowLinkExisting: true,
    allowCreateNew: false,
  },
  position: 1,
  relation: {
    app: "sales",
    model: "order_line",
    inverseField: "sales_order_id",
    targetReadable: true,
    columns: ["description"],
  },
};

describe("M77: Full One-to-Many controls in Wizard & Runtime Widget", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("en");
    mockFetchModelDetail.mockResolvedValue(TARGET_MODEL_DETAIL);
    mockRunOneToManyWizard.mockResolvedValue({
      parentModel: PARENT_MODEL,
      targetModel: TARGET_MODEL_DETAIL,
      createdInverseFieldId: "f-inv",
      inverseFieldId: "f-inv",
      createdFieldId: "f-o2m",
      createdChildModel: false,
    });
    mockFetchRelationOptions.mockResolvedValue({
      items: [
        {
          id: "line-1",
          label: "Existing Line Alpha",
          record: { id: "line-1", description: "Existing Line Alpha" },
        },
        {
          id: "line-2",
          label: "Existing Line Beta",
          record: { id: "line-2", description: "Existing Line Beta" },
        },
      ],
      total: 2,
      hasMore: false,
    });
  });

  it("V322: OneToManyWizardDialog exposes behavior checkboxes, guidance hint, and submits flags", async () => {
    renderWithProviders(
      <OneToManyWizardDialog
        open
        onOpenChange={vi.fn()}
        parentModel={PARENT_MODEL}
        overviewApps={OVERVIEW_APPS}
      />,
    );

    const allowLink = screen.getByTestId("o2m-wizard-allow-link-existing") as HTMLInputElement;
    const allowCreate = screen.getByTestId("o2m-wizard-allow-create-new") as HTMLInputElement;
    const allowReassign = screen.getByTestId("o2m-wizard-allow-reassign") as HTMLInputElement;
    const inverseRequired = screen.getByTestId("o2m-wizard-inverse-required") as HTMLInputElement;

    // Defaults: link=true, create=true, reassign=false, inverseRequired=true
    expect(allowLink.checked).toBe(true);
    expect(allowCreate.checked).toBe(true);
    expect(allowReassign.checked).toBe(false);
    expect(inverseRequired.checked).toBe(true);

    // Hint visible when allowLinkExisting && inverseRequired && !allowReassign
    expect(screen.getByTestId("o2m-wizard-link-existing-hint")).toBeInTheDocument();

    // Toggling allowReassign hides hint
    fireEvent.click(allowReassign);
    expect(screen.queryByTestId("o2m-wizard-link-existing-hint")).not.toBeInTheDocument();

    // Turning allowReassign off brings hint back
    fireEvent.click(allowReassign);
    expect(screen.getByTestId("o2m-wizard-link-existing-hint")).toBeInTheDocument();

    // Unchecking inverseRequired hides hint
    fireEvent.click(inverseRequired);
    expect(screen.queryByTestId("o2m-wizard-link-existing-hint")).not.toBeInTheDocument();

    // Check inverseRequired back, uncheck allowLinkExisting -> hint hides
    fireEvent.click(inverseRequired);
    expect(screen.getByTestId("o2m-wizard-link-existing-hint")).toBeInTheDocument();
    fireEvent.click(allowLink);
    expect(screen.queryByTestId("o2m-wizard-link-existing-hint")).not.toBeInTheDocument();

    // Configure final flags and submit Mode A (existing model, auto-inverse)
    fireEvent.click(allowLink); // true
    fireEvent.click(allowCreate); // false
    fireEvent.click(allowReassign); // true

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
            required: true,
          }),
          field: expect.objectContaining({
            apiName: "order_lines",
            label: "Order Lines",
            allowLinkExisting: true,
            allowCreateNew: false,
            allowReassign: true,
          }),
        }),
      );
    });
  });

  it("V323: OneToManyTableWidget hides Add line when allowCreateNew is false, renders Select Existing, and links records", async () => {
    const onChange = vi.fn();
    const onBlur = vi.fn();

    renderWithProviders(
      <OneToManyTableWidget
        id="field-order-lines"
        field={O2M_FIELD_SELECT_ONLY}
        value=""
        onChange={onChange}
        onBlur={onBlur}
        disabled={false}
        hasError={false}
        companyCode="demo"
        companyId="company-1"
        parentApp="sales"
        parentModel="sales_order"
        resolveTargetModel={(app, model) =>
          app === "sales" && model === "order_line" ? CHILD_CATALOG_MODEL : undefined
        }
        t={i18n.t}
      />,
    );

    // Add line hidden; Select Existing visible
    expect(screen.queryByTestId("o2m-add-order_lines")).not.toBeInTheDocument();
    const selectBtn = screen.getByTestId("o2m-select-existing-btn");
    expect(selectBtn).toBeInTheDocument();

    // Empty state should NOT tell user to click Add line
    expect(
      screen.getByText("No linked records yet. Click Select Existing to begin."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Add line/i)).not.toBeInTheDocument();

    // Open RelationPickerModal and link an existing record
    fireEvent.click(selectBtn);
    await waitFor(() => {
      expect(screen.getByTestId("relation-picker-modal")).toBeInTheDocument();
      expect(screen.getByTestId("relation-picker-row-line-1")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("relation-picker-checkbox-line-1"));
    fireEvent.click(screen.getByTestId("relation-picker-confirm"));

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledTimes(1);
    });
    const payload = JSON.parse(onChange.mock.calls[0]?.[0] as string) as {
      rows: Array<{ id?: string; linked?: boolean; data: Record<string, unknown> }>;
      diff: { link?: string[] };
    };
    expect(payload.rows).toHaveLength(1);
    expect(payload.rows[0]?.id).toBe("line-1");
    expect(payload.rows[0]?.linked).toBe(true);
    expect(payload.diff.link).toEqual(["line-1"]);
  });
});
