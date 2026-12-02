import { type CatalogModel, CSV_UTF8_BOM, ERROR_CODES, escapeCsvCell, parseCsv } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CsvImportDialog } from "@/features/records/CsvImportDialog";
import { buildTemplateCsv, summarizeImportResult } from "@/features/records/csv-helpers";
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

let currentPermissions = { read: true, create: true, update: true, delete: true };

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
          models: [{ ...mockCatalogModel, permissions: currentPermissions }],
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

function flattenKeys(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      out[key] = v;
    } else if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v as Record<string, unknown>, key));
    }
  }
  return out;
}

function collectPlaceholders(str: string): string[] {
  const matches = str.match(/\{\{[^}]+\}\}/g);
  return matches ? [...matches].sort() : [];
}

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

describe("M7.5h CSV Import & Export Web Unit Tests (V89-V92)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    currentPermissions = { read: true, create: true, update: true, delete: true };
  });

  it("V89: Shared CSV parser/formatter parity and EN/AR i18n parity for CSV & error keys", () => {
    const parsed = parseCsv(`${CSV_UTF8_BOM}a,b\r\n"شركة, مصر",-42.50\r\n`);
    expect(parsed).toEqual([
      ["a", "b"],
      ["شركة, مصر", "-42.50"],
    ]);
    expect(escapeCsvCell("-42.50")).toBe("-42.50");
    expect(escapeCsvCell("=1+1")).toBe("'=1+1");

    const enFlat = flattenKeys(en as Record<string, unknown>);
    const arFlat = flattenKeys(ar as Record<string, unknown>);
    expect(Object.keys(enFlat).sort()).toEqual(Object.keys(arFlat).sort());

    for (const key of Object.keys(enFlat)) {
      expect(collectPlaceholders(enFlat[key] ?? "")).toEqual(
        collectPlaceholders(arFlat[key] ?? ""),
      );
    }

    for (const code of ERROR_CODES) {
      expect(enFlat[`errors.${code}`]).toBeTruthy();
      expect(arFlat[`errors.${code}`]).toBeTruthy();
    }
  });

  it("V90: csv-helpers buildTemplateCsv emits UTF-8 BOM + active fields and summarizeImportResult computes canCommit", () => {
    const tpl = buildTemplateCsv(mockCatalogModel);
    expect(tpl.startsWith(CSV_UTF8_BOM)).toBe(true);
    expect(parseCsv(tpl)).toEqual([["code", "customer_name", "amount"]]);

    expect(
      summarizeImportResult({
        dryRun: true,
        totalRows: 3,
        validRows: 2,
        errorRows: 1,
        importedCount: 0,
        errors: [{ row: 2, field: "amount", code: "VALIDATION_FAILED", message: "Invalid" }],
      }).canCommit,
    ).toBe(false);

    expect(
      summarizeImportResult({
        dryRun: true,
        totalRows: 2,
        validRows: 2,
        errorRows: 0,
        importedCount: 0,
        errors: [],
      }).canCommit,
    ).toBe(true);
  });

  it("V91: CsvImportDialog handles template download, dry-run error table, and commit with query invalidation", async () => {
    const user = userEvent.setup();
    const downloadSpy = vi.spyOn(csvApi, "triggerBlobDownload").mockImplementation(() => {});
    const importSpy = vi
      .spyOn(csvApi, "importRecordsCsv")
      .mockResolvedValueOnce({
        dryRun: true,
        totalRows: 2,
        validRows: 1,
        errorRows: 1,
        importedCount: 0,
        errors: [{ row: 3, field: "amount", code: "VALIDATION_FAILED", message: "Must be > 0" }],
      })
      .mockResolvedValueOnce({
        dryRun: true,
        totalRows: 2,
        validRows: 2,
        errorRows: 0,
        importedCount: 0,
        errors: [],
      })
      .mockResolvedValueOnce({
        dryRun: false,
        totalRows: 2,
        validRows: 2,
        errorRows: 0,
        importedCount: 2,
        errors: [],
      });

    const onOpenChange = vi.fn();
    const queryClient = renderWithClient(
      <CsvImportDialog
        open={true}
        onOpenChange={onOpenChange}
        companyCode="CO1"
        companyId="c1"
        appApiName="sales"
        model={mockCatalogModel}
      />,
    );
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    // 1. Download template
    await user.click(screen.getByTestId("csv-download-template-btn"));
    expect(downloadSpy).toHaveBeenCalledWith(expect.any(Blob), "order-template.csv");

    // 2. Upload file -> Dry run with errors
    const badFile = new File(["code,customer_name,amount\nA,Cust,10\nB,Cust,-5"], "bad.csv", {
      type: "text/csv",
    });
    await user.upload(screen.getByTestId("csv-file-input"), badFile);
    await user.click(screen.getByTestId("csv-dry-run-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("csv-errors-table")).toBeInTheDocument();
    });
    expect(screen.getByText("Must be > 0")).toBeInTheDocument();
    expect(screen.getByTestId("csv-import-commit-btn")).toBeDisabled();

    // 3. Upload valid file -> Dry run passes -> Commit enabled
    const goodFile = new File(["code,customer_name,amount\nA,Cust,10\nB,Cust,20"], "good.csv", {
      type: "text/csv",
    });
    await user.upload(screen.getByTestId("csv-file-input"), goodFile);
    await user.click(screen.getByTestId("csv-dry-run-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("csv-import-commit-btn")).toBeEnabled();
    });

    await user.click(screen.getByTestId("csv-import-commit-btn"));
    await waitFor(() => {
      expect(importSpy).toHaveBeenCalledTimes(3);
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["data", "CO1", "sales", "order", "list"],
      });
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it("V92: RecordListPage shows Export CSV for all readers and Import CSV only when create permission is true", () => {
    currentPermissions = { read: true, create: true, update: false, delete: false };
    const { unmount } = (() => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return render(
        <QueryClientProvider client={qc}>
          <I18nextProvider i18n={i18n}>
            <MemoryRouter initialEntries={["/c/CO1/apps/sales/order"]}>
              <Routes>
                <Route path="/c/:companyCode/apps/:app/:model" element={<RecordListPage />} />
              </Routes>
            </MemoryRouter>
          </I18nextProvider>
        </QueryClientProvider>,
      );
    })();

    expect(screen.getByTestId("export-csv-btn")).toBeInTheDocument();
    expect(screen.getByTestId("import-csv-btn")).toBeInTheDocument();
    unmount();

    currentPermissions = { read: true, create: false, update: false, delete: false };
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc2}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={["/c/CO1/apps/sales/order"]}>
            <Routes>
              <Route path="/c/:companyCode/apps/:app/:model" element={<RecordListPage />} />
            </Routes>
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("export-csv-btn")).toBeInTheDocument();
    expect(screen.queryByTestId("import-csv-btn")).not.toBeInTheDocument();
  });
});
