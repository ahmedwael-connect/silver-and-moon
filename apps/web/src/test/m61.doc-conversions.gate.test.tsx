import {
  computeLineRemainingQty,
  type DocConversionDto,
  type DocConversionPreviewResponse,
  type ExecuteDocConversionResponse,
  type FieldDto,
  type MetaOverviewResponseDto,
  type RecordDocLinksResponse,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModelDocConversionsCard } from "@/features/builder/doc-conversions/ModelDocConversionsCard";
import { ConvertDocumentDialog } from "@/features/records/ConvertDocumentDialog";
import { RecordDocLinksBar } from "@/features/records/RecordDocLinksBar";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

const listDocConversionsMock = vi.fn();
const createDocConversionMock = vi.fn();
const updateDocConversionMock = vi.fn();
const deleteDocConversionMock = vi.fn();
const previewDocConversionMock = vi.fn();
const executeDocConversionMock = vi.fn();
const listRecordDocLinksMock = vi.fn();

vi.mock("@/lib/api/doc-conversions", () => ({
  listDocConversions: (...args: unknown[]) => listDocConversionsMock(...args),
  createDocConversion: (...args: unknown[]) => createDocConversionMock(...args),
  updateDocConversion: (...args: unknown[]) => updateDocConversionMock(...args),
  deleteDocConversion: (...args: unknown[]) => deleteDocConversionMock(...args),
  previewDocConversion: (...args: unknown[]) => previewDocConversionMock(...args),
  executeDocConversion: (...args: unknown[]) => executeDocConversionMock(...args),
  listRecordDocLinks: (...args: unknown[]) => listRecordDocLinksMock(...args),
}));

async function createTestI18n(): Promise<typeof i18n> {
  const instance = i18n.createInstance();
  await instance.use(initReactI18next).init({
    lng: "en",
    fallbackLng: "en",
    resources: {
      en: { translation: en },
      ar: { translation: ar },
    },
    interpolation: { escapeValue: false },
  });
  return instance;
}

function makeSourceFields(): FieldDto[] {
  return [
    {
      id: "f-status",
      modelId: "m-order",
      apiName: "status",
      label: "Status",
      type: "select",
      required: true,
      unique: false,
      config: { options: ["draft", "confirmed"] },
      position: 1,
      status: "active",
      physicalColumn: "status",
      createdAt: "2026-12-25T00:00:00.000Z",
    },
    {
      id: "f-customer",
      modelId: "m-order",
      apiName: "customer_name",
      label: "Customer Name",
      type: "text",
      required: true,
      unique: false,
      config: {},
      position: 2,
      status: "active",
      physicalColumn: "customer_name",
      createdAt: "2026-12-25T00:00:00.000Z",
    },
  ];
}

function makeOverviewApps(): MetaOverviewResponseDto["apps"] {
  return [
    {
      id: "app-sales",
      apiName: "sales",
      label: "Sales",
      models: [
        {
          id: "m-order",
          apiName: "sales_order",
          label: "Sales Order",
          scope: "company",
          revision: 1,
          fieldCount: 2,
        },
        {
          id: "m-invoice",
          apiName: "invoice",
          label: "Invoice",
          scope: "company",
          revision: 1,
          fieldCount: 2,
        },
      ],
    },
  ];
}

function makeConversionRule(): DocConversionDto {
  return {
    id: "dc-1",
    appId: "app-sales",
    appApiName: "sales",
    sourceModelId: "m-order",
    sourceModelApiName: "sales_order",
    targetModelId: "m-invoice",
    targetModelApiName: "invoice",
    name: "to_invoice",
    label: "Create Invoice",
    stateField: "status",
    allowedStates: ["confirmed"],
    headerMappings: [{ sourceField: "customer_name", targetField: "customer_name" }],
    lineMapping: null,
    allowPartial: true,
    allowMultiple: true,
    packageManaged: false,
    enabled: true,
    revision: 1,
    createdBy: null,
    updatedBy: null,
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.000Z",
  };
}

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("M61 — Document-to-Document Flow & Traceability", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("V295: ModelDocConversionsCard & DocConversionEditorDialog list and create a conversion rule", async () => {
    const rule = makeConversionRule();
    listDocConversionsMock.mockResolvedValue([rule]);
    createDocConversionMock.mockResolvedValue({
      ...rule,
      id: "dc-2",
      name: "to_delivery",
      label: "Create Delivery",
    });

    const testI18n = await createTestI18n();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={testI18n}>
          <ModelDocConversionsCard
            modelId="m-order"
            fields={makeSourceFields()}
            apps={makeOverviewApps()}
          />
        </I18nextProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("doc-conversion-row-to_invoice")).toBeInTheDocument();
    });
    expect(screen.getByText("Create Invoice")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("add-doc-conversion-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("doc-conversion-editor-dialog")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId("dc-name-input"), { target: { value: "to_delivery" } });
    fireEvent.change(screen.getByTestId("dc-label-input"), {
      target: { value: "Create Delivery" },
    });
    fireEvent.change(screen.getByTestId("dc-target-model-select"), {
      target: { value: "m-invoice" },
    });
    fireEvent.change(screen.getByTestId("dc-state-field-select"), {
      target: { value: "status" },
    });
    fireEvent.change(screen.getByTestId("dc-allowed-states-input"), {
      target: { value: "confirmed" },
    });

    fireEvent.click(screen.getByTestId("dc-add-header-mapping-btn"));
    fireEvent.change(screen.getByTestId("dc-header-source-0"), {
      target: { value: "customer_name" },
    });
    fireEvent.change(screen.getByTestId("dc-header-target-0"), {
      target: { value: "customer_name" },
    });

    fireEvent.click(screen.getByTestId("dc-save-btn"));

    await waitFor(() => {
      expect(createDocConversionMock).toHaveBeenCalledTimes(1);
    });
    expect(createDocConversionMock).toHaveBeenCalledWith({
      sourceModelId: "m-order",
      targetModelId: "m-invoice",
      name: "to_delivery",
      label: "Create Delivery",
      stateField: "status",
      allowedStates: ["confirmed"],
      headerMappings: [{ sourceField: "customer_name", targetField: "customer_name" }],
      lineMapping: null,
      allowPartial: true,
      allowMultiple: true,
      enabled: true,
    });
  });

  it("V296: ConvertDocumentDialog previews remaining qty, edits partial qty, and executes", async () => {
    const preview: DocConversionPreviewResponse = {
      rule: {
        id: "dc-1",
        name: "to_invoice",
        label: "Create Invoice",
        sourceModelApiName: "sales_order",
        targetModelApiName: "invoice",
        allowPartial: true,
        allowMultiple: true,
      },
      sourceRecordId: "so-1",
      headerValues: { customer_name: "Acme" },
      lines: [
        {
          sourceLineId: "line-1",
          originalQty: "10",
          alreadyConvertedQty: "3",
          remainingQty: "7",
          isFullyConverted: false,
          data: { qty: "7" },
        },
        {
          sourceLineId: "line-2",
          originalQty: "5",
          alreadyConvertedQty: "5",
          remainingQty: "0",
          isFullyConverted: true,
          data: { qty: "0" },
        },
      ],
      existingLinkCount: 1,
    };

    const execResult: ExecuteDocConversionResponse = {
      docLinkId: "dl-1",
      conversionId: "dc-1",
      conversionName: "to_invoice",
      conversionLabel: "Create Invoice",
      sourceAppApiName: "sales",
      sourceModelApiName: "sales_order",
      sourceRecordId: "so-1",
      targetAppApiName: "sales",
      targetModelApiName: "invoice",
      targetRecordId: "inv-2",
      convertedLineCount: 1,
      targetRecord: { id: "inv-2" },
    };

    previewDocConversionMock.mockResolvedValue(preview);
    executeDocConversionMock.mockResolvedValue(execResult);

    const onConverted = vi.fn();
    const testI18n = await createTestI18n();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={testI18n}>
          <ConvertDocumentDialog
            open={true}
            onOpenChange={vi.fn()}
            companyId="c-1"
            appApiName="sales"
            modelApiName="sales_order"
            recordId="so-1"
            ruleName="to_invoice"
            ruleLabel="Create Invoice"
            onConverted={onConverted}
          />
        </I18nextProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("convert-preview-lines-table")).toBeInTheDocument();
    });

    const line1Input = screen.getByTestId("convert-line-qty-line-1") as HTMLInputElement;
    expect(line1Input.value).toBe("7");

    const line2Input = screen.getByTestId("convert-line-qty-line-2") as HTMLInputElement;
    expect(line2Input).toBeDisabled();

    fireEvent.change(line1Input, { target: { value: "4.5" } });
    fireEvent.click(screen.getByTestId("convert-confirm-btn"));

    await waitFor(() => {
      expect(executeDocConversionMock).toHaveBeenCalledTimes(1);
    });
    expect(executeDocConversionMock).toHaveBeenCalledWith({
      companyId: "c-1",
      app: "sales",
      model: "sales_order",
      recordId: "so-1",
      ruleName: "to_invoice",
      body: {
        lines: [{ sourceLineId: "line-1", qty: "4.5" }],
      },
    });
    expect(onConverted).toHaveBeenCalledWith(execResult);
  });

  it("V297: RecordDocLinksBar renders upstream/downstream links and computeLineRemainingQty uses exact Decimal math", async () => {
    expect(computeLineRemainingQty("0.3", "0.1")).toEqual({
      remainingQty: "0.2",
      isFullyConverted: false,
    });
    expect(computeLineRemainingQty("5", "5")).toEqual({
      remainingQty: "0",
      isFullyConverted: true,
    });
    expect(computeLineRemainingQty("5", "7")).toEqual({
      remainingQty: "0",
      isFullyConverted: true,
    });

    const links: RecordDocLinksResponse = {
      incoming: [
        {
          id: "link-in",
          conversionId: "dc-0",
          conversionName: "to_order",
          conversionLabel: "Create Order",
          appApiName: "sales",
          modelApiName: "quote",
          modelLabel: "Quote",
          recordId: "11111111-1111-4111-8111-111111111111",
          createdBy: null,
          createdAt: "2026-12-25T00:00:00.000Z",
        },
      ],
      outgoing: [
        {
          id: "link-out",
          conversionId: "dc-1",
          conversionName: "to_invoice",
          conversionLabel: "Create Invoice",
          appApiName: "sales",
          modelApiName: "invoice",
          modelLabel: "Invoice",
          recordId: "22222222-2222-4222-8222-222222222222",
          createdBy: null,
          createdAt: "2026-12-25T00:00:00.000Z",
        },
      ],
    };

    listRecordDocLinksMock.mockResolvedValue(links);

    const testI18n = await createTestI18n();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>
          <I18nextProvider i18n={testI18n}>
            <RecordDocLinksBar
              companyCode="ACME"
              companyId="c-1"
              appApiName="sales"
              modelApiName="sales_order"
              recordId="so-1"
            />
          </I18nextProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("record-doc-links-bar")).toBeInTheDocument();
    });

    expect(screen.getByTestId("doc-links-incoming")).toBeInTheDocument();
    expect(screen.getByTestId("doc-link-incoming-link-in")).toHaveAttribute(
      "href",
      "/c/ACME/apps/sales/quote/11111111-1111-4111-8111-111111111111",
    );
    expect(screen.getByTestId("doc-links-outgoing")).toBeInTheDocument();
    expect(screen.getByTestId("doc-link-outgoing-link-out")).toHaveAttribute(
      "href",
      "/c/ACME/apps/sales/invoice/22222222-2222-4222-8222-222222222222",
    );
  });

  it("V298: EN/AR i18n parity for all M61 docConversions keys", () => {
    const enBuilderKeys = flattenKeys(en.builder.docConversions as Record<string, unknown>);
    const arBuilderKeys = flattenKeys(ar.builder.docConversions as Record<string, unknown>);
    expect(arBuilderKeys).toEqual(enBuilderKeys);

    const enRecordKeys = flattenKeys(en.records.docConversions as Record<string, unknown>);
    const arRecordKeys = flattenKeys(ar.records.docConversions as Record<string, unknown>);
    expect(arRecordKeys).toEqual(enRecordKeys);
  });
});
