import {
  type AdminCompanyDto,
  type ConvertCurrencyResult,
  type CurrencyDto,
  type ExchangeRateDto,
  formatCurrencyAmount,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  convertCurrency,
  createAdminCurrency,
  deleteExchangeRate,
  listAdminCurrencies,
  listExchangeRates,
  updateAdminCurrency,
  upsertExchangeRate,
} from "@/lib/api/currencies";
import { fetchAdminCompanies, updateAdminCompany } from "@/lib/api/admin";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import { SettingsCurrenciesPage } from "@/routes/settings-currencies";

vi.mock("@/lib/api/admin", () => ({
  fetchAdminCompanies: vi.fn(),
  updateAdminCompany: vi.fn(),
}));

vi.mock("@/lib/api/currencies", () => ({
  listAdminCurrencies: vi.fn(),
  createAdminCurrency: vi.fn(),
  updateAdminCurrency: vi.fn(),
  listExchangeRates: vi.fn(),
  upsertExchangeRate: vi.fn(),
  deleteExchangeRate: vi.fn(),
  fetchRuntimeCurrencies: vi.fn(),
  convertCurrency: vi.fn(),
}));

const MOCK_COMPANY: AdminCompanyDto = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "ACME",
  name: "Acme Corp",
  isActive: true,
  baseCurrencyCode: "EGP",
  memberCount: 3,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const KWD_CURRENCY: CurrencyDto = {
  code: "KWD",
  name: "Kuwaiti Dinar",
  symbol: "KD",
  symbolPosition: "after",
  decimalPlaces: 3,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const MOCK_CURRENCIES: CurrencyDto[] = [
  {
    code: "EGP",
    name: "Egyptian Pound",
    symbol: "E£",
    symbolPosition: "after",
    decimalPlaces: 2,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    code: "USD",
    name: "US Dollar",
    symbol: "$",
    symbolPosition: "before",
    decimalPlaces: 2,
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  KWD_CURRENCY,
];

const MOCK_RATES: ExchangeRateDto[] = [
  {
    id: "22222222-2222-4222-8222-222222222222",
    companyId: MOCK_COMPANY.id,
    currencyCode: "USD",
    effectiveDate: "2026-01-15",
    rate: "50.25",
    createdBy: null,
    createdAt: "2026-01-15T00:00:00.000Z",
  },
];

function collectLeafKeys(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    return prefix ? [prefix] : [];
  }
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectLeafKeys(v, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

function renderWithQueryClient(ui: React.ReactElement): ReturnType<typeof render> {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("M59 — Multi-Currency & Exchange Rates Engine (V287–V290)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchAdminCompanies).mockResolvedValue([MOCK_COMPANY]);
    vi.mocked(updateAdminCompany).mockResolvedValue(MOCK_COMPANY);
    vi.mocked(listAdminCurrencies).mockResolvedValue(MOCK_CURRENCIES);
    vi.mocked(listExchangeRates).mockResolvedValue(MOCK_RATES);
    vi.mocked(updateAdminCurrency).mockResolvedValue({
      ...KWD_CURRENCY,
      isActive: false,
    });
    vi.mocked(createAdminCurrency).mockResolvedValue(KWD_CURRENCY);
    vi.mocked(upsertExchangeRate).mockResolvedValue({
      id: "33333333-3333-4333-8333-333333333333",
      companyId: MOCK_COMPANY.id,
      currencyCode: "USD",
      effectiveDate: "2026-02-01",
      rate: "51.50",
      createdBy: null,
      createdAt: "2026-02-01T00:00:00.000Z",
    });
    vi.mocked(deleteExchangeRate).mockResolvedValue(undefined);
  });

  it("V287: SettingsCurrenciesPage renders currencies, toggles active, and adds a dated exchange rate", async () => {
    renderWithQueryClient(<SettingsCurrenciesPage />);

    expect(await screen.findByTestId("currency-row-EGP")).toBeInTheDocument();
    expect(screen.getByTestId("currency-row-USD")).toBeInTheDocument();
    expect(screen.getByTestId("currency-row-KWD")).toBeInTheDocument();

    // Toggle KWD active status
    fireEvent.click(screen.getByTestId("toggle-currency-KWD"));
    await waitFor(() => {
      expect(updateAdminCurrency).toHaveBeenCalledWith("KWD", { isActive: false });
    });

    // Add a dated exchange rate
    fireEvent.change(screen.getByTestId("rate-currency-select"), { target: { value: "USD" } });
    fireEvent.change(screen.getByTestId("rate-date-input"), { target: { value: "2026-02-01" } });
    fireEvent.change(screen.getByTestId("rate-value-input"), { target: { value: "51.50" } });
    fireEvent.click(screen.getByTestId("save-rate-btn"));

    await waitFor(() => {
      expect(upsertExchangeRate).toHaveBeenCalledWith(MOCK_COMPANY.id, {
        currencyCode: "USD",
        effectiveDate: "2026-02-01",
        rate: "51.50",
      });
    });
  });

  it("V288: SettingsCurrenciesPage conversion calculator calls convertCurrency and displays exact formatted result", async () => {
    const mockResult: ConvertCurrencyResult = {
      amount: "100",
      from: "USD",
      to: "EGP",
      date: "2026-02-01",
      rateFromToBase: "50.25",
      rateToToBase: "1",
      convertedAmount: "5025.00",
      formatted: "5,025.00 E£",
    };
    vi.mocked(convertCurrency).mockResolvedValue(mockResult);

    renderWithQueryClient(<SettingsCurrenciesPage />);

    await screen.findByTestId("currency-row-USD");

    fireEvent.change(screen.getByTestId("conv-amount-input"), { target: { value: "100" } });
    fireEvent.change(screen.getByTestId("conv-from-select"), { target: { value: "USD" } });
    fireEvent.change(screen.getByTestId("conv-to-select"), { target: { value: "EGP" } });
    fireEvent.change(screen.getByTestId("conv-date-input"), { target: { value: "2026-02-01" } });
    fireEvent.click(screen.getByTestId("convert-currency-btn"));

    await waitFor(() => {
      expect(convertCurrency).toHaveBeenCalledWith(MOCK_COMPANY.id, {
        amount: "100",
        from: "USD",
        to: "EGP",
        date: "2026-02-01",
      });
    });

    expect(await screen.findByTestId("converter-formatted-value")).toHaveTextContent("5,025.00 E£");
  });

  it("V289: formatCurrencyAmount honors symbol, symbolPosition, and decimalPlaces (2 for EGP/USD, 3 for KWD)", () => {
    const egpFormatted = formatCurrencyAmount("1234.5", {
      code: "EGP",
      symbol: "E£",
      symbolPosition: "after",
      decimalPlaces: 2,
    });
    expect(egpFormatted).toBe("1,234.50 E£");

    const usdFormatted = formatCurrencyAmount("1234.567", {
      code: "USD",
      symbol: "$",
      symbolPosition: "before",
      decimalPlaces: 2,
    });
    expect(usdFormatted).toBe("$1,234.57");

    const kwdFormatted = formatCurrencyAmount("12.3", {
      code: "KWD",
      symbol: "KD",
      symbolPosition: "after",
      decimalPlaces: 3,
    });
    expect(kwdFormatted).toBe("12.300 KD");
  });

  it("V290: EN/AR i18n parity for all M59 keys", () => {
    const enCurrenciesKeys = collectLeafKeys(en.settings.currencies, "settings.currencies");
    const arCurrenciesKeys = collectLeafKeys(ar.settings.currencies, "settings.currencies");
    expect(enCurrenciesKeys.length).toBeGreaterThan(20);
    expect(arCurrenciesKeys).toEqual(enCurrenciesKeys);

    expect(en.settings.nav.currencies).toBeTruthy();
    expect(ar.settings.nav.currencies).toBeTruthy();
    expect(en.settings.home.currenciesTitle).toBeTruthy();
    expect(ar.settings.home.currenciesTitle).toBeTruthy();
    expect(en.builder.fieldEditor.decimal.currencyField).toBeTruthy();
    expect(ar.builder.fieldEditor.decimal.currencyField).toBeTruthy();
    expect(en.builder.fieldEditor.appearance.widgets.currency_code).toBeTruthy();
    expect(ar.builder.fieldEditor.appearance.widgets.currency_code).toBeTruthy();
    expect(en.widgets.currencyCode.placeholder).toBeTruthy();
    expect(ar.widgets.currencyCode.placeholder).toBeTruthy();
  });
});
