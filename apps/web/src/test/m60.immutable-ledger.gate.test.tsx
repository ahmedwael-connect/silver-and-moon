import { checkDoubleEntryBalance, type ModelWithFieldsDto, negateDecimalValue } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModelLedgerCard } from "@/features/builder/ModelLedgerCard";
import { ReverseEntryDialog } from "@/features/records/ReverseEntryDialog";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

const updateModelSettingsMock = vi.fn();
const reverseLedgerRecordMock = vi.fn();

vi.mock("@/lib/api/meta", () => ({
  updateModelSettings: (...args: unknown[]) => updateModelSettingsMock(...args),
}));

vi.mock("@/lib/api/ledger", () => ({
  reverseLedgerRecord: (...args: unknown[]) => reverseLedgerRecordMock(...args),
}));

vi.mock("@/lib/api/catalog", () => ({
  clearCatalogEtagCache: vi.fn(),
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

function makeModel(): ModelWithFieldsDto {
  return {
    id: "m-journal",
    appId: "app-accounting",
    apiName: "journal_entry",
    label: "Journal Entry",
    scope: "company",
    physicalSchema: "app_accounting",
    physicalTable: "journal_entry",
    revision: 3,
    status: "active",
    settings: {},
    createdAt: "2026-12-25T00:00:00.000Z",
    fields: [
      {
        id: "f-state",
        modelId: "m-journal",
        apiName: "status",
        label: "Status",
        type: "select",
        required: true,
        unique: false,
        config: { options: ["draft", "posted"] },
        position: 1,
        status: "active",
        physicalColumn: "status",
        createdAt: "2026-12-25T00:00:00.000Z",
      },
      {
        id: "f-date",
        modelId: "m-journal",
        apiName: "entry_date",
        label: "Entry Date",
        type: "date",
        required: true,
        unique: false,
        config: {},
        position: 2,
        status: "active",
        physicalColumn: "entry_date",
        createdAt: "2026-12-25T00:00:00.000Z",
      },
      {
        id: "f-total",
        modelId: "m-journal",
        apiName: "total_amount",
        label: "Total Amount",
        type: "decimal",
        required: false,
        unique: false,
        config: { precision: 18, scale: 2 },
        position: 3,
        status: "active",
        physicalColumn: "total_amount",
        createdAt: "2026-12-25T00:00:00.000Z",
      },
      {
        id: "f-lines",
        modelId: "m-journal",
        apiName: "lines",
        label: "Lines",
        type: "one_to_many",
        required: false,
        unique: false,
        config: { targetModelId: "m-journal-line", inverseField: "entry_id" },
        position: 4,
        status: "active",
        physicalColumn: "",
        createdAt: "2026-12-25T00:00:00.000Z",
      },
    ],
  };
}

function collectKeyPaths(obj: Record<string, unknown>, prefix = ""): string[] {
  const paths: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      paths.push(...collectKeyPaths(value as Record<string, unknown>, next));
    } else {
      paths.push(next);
    }
  }
  return paths.sort();
}

describe("M60 — Immutable Ledger, Reversal Engine, Balance Guard & Fiscal Locks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("V291: ModelLedgerCard configures when_posted mode, dateField, lineSwapPairs, and balanceCheck and saves via updateModelSettings", async () => {
    const model = makeModel();
    const updatedModel: ModelWithFieldsDto = { ...model, revision: 4 };
    updateModelSettingsMock.mockResolvedValueOnce(updatedModel);

    const testI18n = await createTestI18n();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <I18nextProvider i18n={testI18n}>
        <QueryClientProvider client={queryClient}>
          <ModelLedgerCard model={model} />
        </QueryClientProvider>
      </I18nextProvider>,
    );

    fireEvent.click(screen.getByTestId("ledger-enabled-checkbox"));
    fireEvent.change(screen.getByTestId("ledger-mode-select"), {
      target: { value: "when_posted" },
    });
    fireEvent.change(screen.getByTestId("ledger-state-field-select"), {
      target: { value: "status" },
    });
    fireEvent.change(screen.getByTestId("ledger-posted-states-input"), {
      target: { value: "posted, confirmed" },
    });
    fireEvent.change(screen.getByTestId("ledger-date-field-select"), {
      target: { value: "entry_date" },
    });
    fireEvent.change(screen.getByTestId("ledger-negate-fields-input"), {
      target: { value: "total_amount" },
    });
    fireEvent.change(screen.getByTestId("ledger-line-o2m-select"), {
      target: { value: "lines" },
    });

    fireEvent.click(screen.getByTestId("ledger-add-swap-pair-btn"));
    fireEvent.change(screen.getByTestId("ledger-swap-a-0"), {
      target: { value: "debit" },
    });
    fireEvent.change(screen.getByTestId("ledger-swap-b-0"), {
      target: { value: "credit" },
    });

    fireEvent.click(screen.getByTestId("ledger-balance-check-enabled"));
    fireEvent.change(screen.getByTestId("ledger-balance-o2m-select"), {
      target: { value: "lines" },
    });
    fireEvent.change(screen.getByTestId("ledger-balance-debit-input"), {
      target: { value: "debit" },
    });
    fireEvent.change(screen.getByTestId("ledger-balance-credit-input"), {
      target: { value: "credit" },
    });

    fireEvent.click(screen.getByTestId("ledger-save-btn"));

    await waitFor(() => {
      expect(updateModelSettingsMock).toHaveBeenCalledTimes(1);
    });

    expect(updateModelSettingsMock).toHaveBeenCalledWith("m-journal", {
      baseRevision: 3,
      ledgerConfig: {
        enabled: true,
        mode: "when_posted",
        stateField: "status",
        postedStates: ["posted", "confirmed"],
        dateField: "entry_date",
        negateFields: ["total_amount"],
        lineO2mField: "lines",
        lineNegateFields: [],
        lineSwapPairs: [{ fieldA: "debit", fieldB: "credit" }],
        balanceCheck: {
          o2mField: "lines",
          debitField: "debit",
          creditField: "credit",
        },
      },
    });
  });

  it("V292: ReverseEntryDialog submits reversal date and reason and calls reverseLedgerRecord", async () => {
    const onOpenChange = vi.fn();
    const onReversed = vi.fn();
    reverseLedgerRecordMock.mockResolvedValueOnce({
      reversalRecord: { id: "rev-record-1", createdAt: "", updatedAt: "" },
      reversal: {
        id: "rev-link-1",
        appId: "app-1",
        modelId: "m-1",
        companyId: "c-1",
        originalRecordId: "orig-1",
        reversalRecordId: "rev-record-1",
        reason: "Duplicate invoice",
        reversalDate: "2026-12-25",
        reversedBy: "u-1",
        createdAt: "2026-12-25T10:00:00.000Z",
      },
    });

    const testI18n = await createTestI18n();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <I18nextProvider i18n={testI18n}>
        <QueryClientProvider client={queryClient}>
          <ReverseEntryDialog
            open={true}
            onOpenChange={onOpenChange}
            companyId="c-1"
            appApiName="accounting"
            modelApiName="journal_entry"
            recordId="orig-1"
            onReversed={onReversed}
          />
        </QueryClientProvider>
      </I18nextProvider>,
    );

    expect(screen.getByTestId("reverse-entry-dialog")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("reverse-entry-date-input"), {
      target: { value: "2026-12-20" },
    });
    fireEvent.change(screen.getByTestId("reverse-entry-reason-input"), {
      target: { value: "Duplicate invoice" },
    });
    fireEvent.click(screen.getByTestId("reverse-entry-submit-btn"));

    await waitFor(() => {
      expect(reverseLedgerRecordMock).toHaveBeenCalledTimes(1);
    });

    expect(reverseLedgerRecordMock).toHaveBeenCalledWith({
      companyId: "c-1",
      app: "accounting",
      model: "journal_entry",
      recordId: "orig-1",
      body: {
        reversalDate: "2026-12-20",
        reason: "Duplicate invoice",
      },
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onReversed).toHaveBeenCalledWith("rev-record-1");
  });

  it("V293: checkDoubleEntryBalance and negateDecimalValue perform exact Decimal math", () => {
    const balanced = checkDoubleEntryBalance(
      [
        { debit: "0.1", credit: "0" },
        { debit: "0.2", credit: "0" },
        { debit: "0", credit: "0.3" },
      ],
      "debit",
      "credit",
    );
    expect(balanced.balanced).toBe(true);
    expect(balanced.totalDebit).toBe("0.3");
    expect(balanced.totalCredit).toBe("0.3");
    expect(balanced.difference).toBe("0");

    const unbalanced = checkDoubleEntryBalance(
      [
        { debit: "100.00", credit: "0" },
        { debit: "0", credit: "99.99" },
      ],
      "debit",
      "credit",
    );
    expect(unbalanced.balanced).toBe(false);
    expect(unbalanced.difference).toBe("0.01");

    expect(negateDecimalValue("125.50")).toBe("-125.5");
    expect(negateDecimalValue("-40.25")).toBe("40.25");
    expect(negateDecimalValue("0")).toBe("0");
    expect(negateDecimalValue(null)).toBeNull();
    expect(negateDecimalValue(undefined)).toBeNull();
    expect(negateDecimalValue("   ")).toBeNull();
  });

  it("V294: EN/AR i18n keys have 100% parity for all M60 namespaces", () => {
    const enBuilderLedger = collectKeyPaths(en.builder.ledger);
    const arBuilderLedger = collectKeyPaths(ar.builder.ledger);
    expect(enBuilderLedger).toEqual(arBuilderLedger);

    const enRecordsLedger = collectKeyPaths(en.records.ledger);
    const arRecordsLedger = collectKeyPaths(ar.records.ledger);
    expect(enRecordsLedger).toEqual(arRecordsLedger);

    expect(typeof en.settings.companies.fiscalLockDate).toBe("string");
    expect(typeof ar.settings.companies.fiscalLockDate).toBe("string");
    expect(typeof en.settings.companies.fiscalLockDateHint).toBe("string");
    expect(typeof ar.settings.companies.fiscalLockDateHint).toBe("string");
  });
});
