import { type CatalogModel } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CsvImportDialog } from "@/features/records/CsvImportDialog";
import * as csvApi from "@/lib/api/csv";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import { RecordListPage } from "@/routes/record-list";

const mockCatalogModel: CatalogModel = {
  apiName: "order",
  label: "Order",
  scope: "company",
  revision: 1,
  softDelete: false,
  displayField: "code",
  defaultColumns: ["code", "customer_name"],
  permissions: { read: true, create: true, update: true, delete: true },
  fields: [
    {
      apiName: "code",
      label: "Code",
      type: "text",
      required: true,
      unique: true,
      position: 0,
      config: {},
    },
    {
      apiName: "customer_name",
      label: "Customer Name",
      type: "text",
      required: true,
      unique: false,
      position: 1,
      config: {},
    },
    {
      apiName: "amount",
      label: "Amount",
      type: "decimal",
      required: true,
      unique: false,
      position: 2,
      config: { precision: 12, scale: 2 },
    },
  ],
};

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u1", roles: ["admin"] },
  }),
}));

vi.mock("@/features/companies/CompanyContext", () => ({
  useCompany: () => ({
    company: { id: "c1", code: "CO1", name: "Company 1", isDefault: true, isActive: true },
  }),
}));

vi.mock("@/features/catalog/useCatalog", () => ({
  useCatalog: () => ({
    isPending: false,
    isError: false,
    refetch: vi.fn(),
    data: {
      apps: [
        {
          apiName: "sales",
          label: "Sales",
          models: [mockCatalogModel],
        },
      ],
    },
  }),
}));

vi.mock("@/features/records/useRecordList", () => ({
  useRecordList: () => ({
    isInitialLoading: false,
    isFetching: false,
    pageError: null,
    inlineFilterError: null,
    refetch: vi.fn(),
    data: {
      data: [],
      page: { limit: 25, offset: 0, hasMore: false, total: 0 },
    },
  }),
}));

function renderWithClient(ui: ReactElement, route = "/"): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
  return queryClient;
}

describe("M38 Native Excel Import/Export & Column Mapping Wizard (V216-V218)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("V216: 3-step Import Wizard navigation (Upload -> Map Columns & Upsert Key -> Review & Commit)", async () => {
    const user = userEvent.setup();
    const previewSpy = vi.spyOn(csvApi, "previewImportFile").mockResolvedValue({
      format: "xlsx",
      headers: ["Order Code", "Client", "Internal Note"],
      sampleRows: [["SO-1", "Acme", "skip me"]],
      totalRows: 2,
      suggestedMapping: {
        "Order Code": "code",
        Client: "customer_name",
        "Internal Note": null,
      },
    });
    const importSpy = vi.spyOn(csvApi, "importRecordsCsv").mockResolvedValue({
      dryRun: true,
      totalRows: 2,
      validRows: 2,
      updatedRows: 1,
      errorRows: 0,
      importedCount: 0,
      errors: [],
    });

    renderWithClient(
      <CsvImportDialog
        open={true}
        onOpenChange={vi.fn()}
        companyCode="CO1"
        companyId="c1"
        appApiName="sales"
        model={mockCatalogModel}
      />,
    );

    expect(screen.getByTestId("import-step-indicator-upload")).toHaveAttribute(
      "aria-current",
      "step",
    );

    const file = new File(["fake-xlsx"], "orders.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    await user.upload(screen.getByTestId("csv-file-input"), file);
    await user.click(screen.getByTestId("csv-preview-btn"));

    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("import-step-map")).toBeInTheDocument();
    });
    expect(screen.getByTestId("import-step-indicator-map")).toHaveAttribute("aria-current", "step");

    await user.click(screen.getByTestId("csv-dry-run-btn"));
    await waitFor(() => {
      expect(importSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("csv-dry-run-summary")).toBeInTheDocument();
    });
    expect(screen.getByTestId("import-step-indicator-review")).toHaveAttribute(
      "aria-current",
      "step",
    );

    await user.click(screen.getByTestId("import-back-btn"));
    expect(screen.getByTestId("import-step-map")).toBeInTheDocument();
  });

  it("V217: Column mapping overrides, Skip column, Upsert Key selection, and created/updated/error summary badges", async () => {
    const user = userEvent.setup();
    vi.spyOn(csvApi, "previewImportFile").mockResolvedValue({
      format: "csv",
      headers: ["Ref", "Buyer", "Extra"],
      sampleRows: [["ORD-1", "Globex", "ignore"]],
      totalRows: 3,
      suggestedMapping: {
        Ref: null,
        Buyer: null,
        Extra: null,
      },
    });
    const importSpy = vi.spyOn(csvApi, "importRecordsCsv").mockResolvedValueOnce({
      dryRun: true,
      totalRows: 3,
      validRows: 3,
      updatedRows: 1,
      errorRows: 0,
      importedCount: 0,
      errors: [],
    });

    renderWithClient(
      <CsvImportDialog
        open={true}
        onOpenChange={vi.fn()}
        companyCode="CO1"
        companyId="c1"
        appApiName="sales"
        model={mockCatalogModel}
      />,
    );

    const file = new File(["Ref,Buyer,Extra\nORD-1,Globex,ignore"], "mapped.csv", {
      type: "text/csv",
    });
    await user.upload(screen.getByTestId("csv-file-input"), file);
    await user.click(screen.getByTestId("csv-preview-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("import-mapping-table")).toBeInTheDocument();
    });

    await user.selectOptions(screen.getByTestId("import-map-select-0"), "code");
    await user.selectOptions(screen.getByTestId("import-map-select-1"), "customer_name");
    await user.selectOptions(screen.getByTestId("import-map-select-2"), "__skip__");
    await user.selectOptions(screen.getByTestId("import-upsert-key-select"), "code");
    await user.click(screen.getByTestId("csv-dry-run-btn"));

    await waitFor(() => {
      expect(importSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          dryRun: true,
          upsertKey: "code",
          mapping: { Ref: "code", Buyer: "customer_name", Extra: null },
        }),
      );
      expect(screen.getByTestId("import-created-count")).toHaveTextContent("2");
      expect(screen.getByTestId("import-updated-count")).toHaveTextContent("1");
      expect(screen.getByTestId("import-error-count")).toHaveTextContent("0");
    });
  });

  it("V218: 100% EN/AR i18n parity for all new M38 keys & Export menu options", () => {
    const enCsv = en.csv as Record<string, string>;
    const arCsv = ar.csv as Record<string, string>;
    expect(Object.keys(enCsv).sort()).toEqual(Object.keys(arCsv).sort());
    expect(enCsv.exportXlsx).toBeTruthy();
    expect(arCsv.exportXlsx).toBeTruthy();
    expect(enCsv.upsertKeyLabel).toBeTruthy();
    expect(arCsv.upsertKeyLabel).toBeTruthy();

    renderWithClient(
      <Routes>
        <Route path="/c/:companyCode/apps/:app/:model" element={<RecordListPage />} />
      </Routes>,
      "/c/CO1/apps/sales/order",
    );

    expect(screen.getByTestId("export-csv-btn")).toBeInTheDocument();
    expect(screen.getByTestId("export-xlsx-btn")).toBeInTheDocument();
  });
});
