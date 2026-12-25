import {
  type ConvertCurrencyResult,
  type CurrencyDto,
  type CurrencySymbolPosition,
  formatCurrencyAmount,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Coins, Plus, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchAdminCompanies, updateAdminCompany } from "@/lib/api/admin";
import {
  convertCurrency,
  createAdminCurrency,
  deleteExchangeRate,
  listAdminCurrencies,
  listExchangeRates,
  updateAdminCurrency,
  upsertExchangeRate,
} from "@/lib/api/currencies";
import { queryKeys } from "@/lib/query-keys";

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

const SELECT_CLASS =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function SettingsCurrenciesPage(): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("");
  const [baseCurrencyDraft, setBaseCurrencyDraft] = useState<string>("");
  const [baseSavedNotice, setBaseSavedNotice] = useState(false);

  const [addCurrencyOpen, setAddCurrencyOpen] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newSymbol, setNewSymbol] = useState("");
  const [newSymbolPos, setNewSymbolPos] = useState<CurrencySymbolPosition>("before");
  const [newDecimals, setNewDecimals] = useState("2");
  const [addCurrencyError, setAddCurrencyError] = useState<string | null>(null);

  const [rateCurrencyCode, setRateCurrencyCode] = useState("");
  const [rateEffectiveDate, setRateEffectiveDate] = useState(() => getTodayIso());
  const [rateValue, setRateValue] = useState("");
  const [rateError, setRateError] = useState<string | null>(null);

  const [convAmount, setConvAmount] = useState("100");
  const [convFrom, setConvFrom] = useState("");
  const [convTo, setConvTo] = useState("");
  const [convDate, setConvDate] = useState("");
  const [convResult, setConvResult] = useState<ConvertCurrencyResult | null>(null);
  const [convError, setConvError] = useState<string | null>(null);

  const companiesQuery = useQuery({
    queryKey: queryKeys.admin.companies(),
    queryFn: ({ signal }) => fetchAdminCompanies(signal),
  });

  const currenciesQuery = useQuery({
    queryKey: queryKeys.admin.currencies(),
    queryFn: ({ signal }) => listAdminCurrencies(signal),
  });

  const companies = useMemo(() => companiesQuery.data ?? [], [companiesQuery.data]);
  const currencies = useMemo(() => currenciesQuery.data ?? [], [currenciesQuery.data]);
  const activeCurrencies = useMemo(() => currencies.filter((c) => c.isActive), [currencies]);

  const activeCompany = useMemo(() => {
    if (companies.length === 0) return null;
    if (selectedCompanyId) {
      const found = companies.find((c) => c.id === selectedCompanyId);
      if (found) return found;
    }
    return companies[0] ?? null;
  }, [companies, selectedCompanyId]);

  useEffect(() => {
    if (!selectedCompanyId && activeCompany) {
      setSelectedCompanyId(activeCompany.id);
    }
  }, [activeCompany, selectedCompanyId]);

  useEffect(() => {
    if (activeCompany) {
      const currentBase = activeCompany.baseCurrencyCode ?? activeCurrencies[0]?.code ?? "USD";
      setBaseCurrencyDraft(currentBase);
      setBaseSavedNotice(false);
    }
  }, [activeCompany, activeCurrencies]);

  useEffect(() => {
    if (!rateCurrencyCode && activeCurrencies.length > 0) {
      const base = activeCompany?.baseCurrencyCode;
      const nonBase = activeCurrencies.find((c) => c.code !== base) ?? activeCurrencies[0];
      if (nonBase) {
        setRateCurrencyCode(nonBase.code);
      }
    }
  }, [activeCurrencies, activeCompany?.baseCurrencyCode, rateCurrencyCode]);

  useEffect(() => {
    if (!convFrom && activeCurrencies.length > 0) {
      const base = activeCompany?.baseCurrencyCode;
      const firstNonBase = activeCurrencies.find((c) => c.code !== base) ?? activeCurrencies[0];
      if (firstNonBase) {
        setConvFrom(firstNonBase.code);
      }
    }
    if (!convTo && activeCurrencies.length > 0) {
      setConvTo(activeCompany?.baseCurrencyCode ?? activeCurrencies[0]?.code ?? "");
    }
  }, [activeCurrencies, activeCompany?.baseCurrencyCode, convFrom, convTo]);

  const ratesQuery = useQuery({
    queryKey: queryKeys.admin.exchangeRates(activeCompany?.id ?? ""),
    queryFn: ({ signal }) => listExchangeRates(activeCompany?.id ?? "", undefined, signal),
    enabled: Boolean(activeCompany?.id),
  });

  const updateBaseMutation = useMutation({
    mutationFn: async () => {
      if (!activeCompany) {
        throw new Error(t("settings.currencies.noCompany"));
      }
      return updateAdminCompany(activeCompany.id, { baseCurrencyCode: baseCurrencyDraft });
    },
    onSuccess: async () => {
      setBaseSavedNotice(true);
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.companies() });
      if (activeCompany) {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.currencies.runtime(activeCompany.id),
        });
      }
    },
  });

  const toggleCurrencyMutation = useMutation({
    mutationFn: (currency: CurrencyDto) =>
      updateAdminCurrency(currency.code, { isActive: !currency.isActive }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.currencies() });
      if (activeCompany) {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.currencies.runtime(activeCompany.id),
        });
      }
    },
  });

  const createCurrencyMutation = useMutation({
    mutationFn: () => {
      const parsedDecimals = Number.parseInt(newDecimals, 10);
      return createAdminCurrency({
        code: newCode.trim().toUpperCase(),
        name: newName.trim(),
        symbol: newSymbol.trim(),
        symbolPosition: newSymbolPos,
        decimalPlaces: Number.isNaN(parsedDecimals) ? 2 : parsedDecimals,
        isActive: true,
      });
    },
    onSuccess: async () => {
      setAddCurrencyError(null);
      setAddCurrencyOpen(false);
      setNewCode("");
      setNewName("");
      setNewSymbol("");
      setNewSymbolPos("before");
      setNewDecimals("2");
      await queryClient.invalidateQueries({ queryKey: queryKeys.admin.currencies() });
    },
    onError: (err) => {
      setAddCurrencyError(getErrorMessage(err, t("settings.currencies.errors.createFailed")));
    },
  });

  const upsertRateMutation = useMutation({
    mutationFn: () => {
      if (!activeCompany) {
        throw new Error(t("settings.currencies.noCompany"));
      }
      return upsertExchangeRate(activeCompany.id, {
        currencyCode: rateCurrencyCode,
        effectiveDate: rateEffectiveDate,
        rate: rateValue.trim(),
      });
    },
    onSuccess: async () => {
      setRateError(null);
      setRateValue("");
      if (activeCompany) {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.admin.exchangeRates(activeCompany.id),
        });
        await queryClient.invalidateQueries({
          queryKey: queryKeys.currencies.runtime(activeCompany.id),
        });
      }
    },
    onError: (err) => {
      setRateError(getErrorMessage(err, t("settings.currencies.errors.rateFailed")));
    },
  });

  const deleteRateMutation = useMutation({
    mutationFn: (rateId: string) => {
      if (!activeCompany) {
        throw new Error(t("settings.currencies.noCompany"));
      }
      return deleteExchangeRate(activeCompany.id, rateId);
    },
    onSuccess: async () => {
      if (activeCompany) {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.admin.exchangeRates(activeCompany.id),
        });
        await queryClient.invalidateQueries({
          queryKey: queryKeys.currencies.runtime(activeCompany.id),
        });
      }
    },
  });

  const convertMutation = useMutation({
    mutationFn: () => {
      if (!activeCompany) {
        throw new Error(t("settings.currencies.noCompany"));
      }
      return convertCurrency(activeCompany.id, {
        amount: convAmount.trim(),
        from: convFrom,
        to: convTo,
        ...(convDate.trim().length > 0 ? { date: convDate.trim() } : {}),
      });
    },
    onSuccess: (result) => {
      setConvError(null);
      setConvResult(result);
    },
    onError: (err) => {
      setConvResult(null);
      setConvError(getErrorMessage(err, t("settings.currencies.errors.convertFailed")));
    },
  });

  const handleAddCurrencySubmit = (e: FormEvent): void => {
    e.preventDefault();
    setAddCurrencyError(null);
    createCurrencyMutation.mutate();
  };

  const handleAddRateSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setRateError(null);
    upsertRateMutation.mutate();
  };

  const handleConvertSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setConvError(null);
    convertMutation.mutate();
  };

  const isLoading = companiesQuery.isPending || currenciesQuery.isPending;
  const loadError = companiesQuery.error ?? currenciesQuery.error;
  const exchangeRates = ratesQuery.data ?? [];

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Coins className="h-6 w-6 text-primary" aria-hidden="true" />
            <span>{t("settings.currencies.heading")}</span>
          </h1>
          <p className="text-sm text-muted-foreground">{t("settings.currencies.subtitle")}</p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setAddCurrencyError(null);
            setAddCurrencyOpen(true);
          }}
          data-testid="add-currency-btn"
        >
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          <span>{t("settings.currencies.addCurrency")}</span>
        </Button>
      </div>

      {isLoading && <PageLoading />}

      {!isLoading && loadError && (
        <ErrorState
          error={loadError}
          onRetry={() => {
            void companiesQuery.refetch();
            void currenciesQuery.refetch();
          }}
        />
      )}

      {!isLoading && !loadError && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t("settings.currencies.baseCurrency.title")}</CardTitle>
              <CardDescription>{t("settings.currencies.baseCurrency.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {companies.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("settings.currencies.noCompany")}
                </p>
              ) : (
                <div className="flex flex-wrap items-end gap-4">
                  <div className="min-w-[200px] space-y-1.5">
                    <Label htmlFor="currency-company-select">
                      {t("settings.currencies.baseCurrency.companyLabel")}
                    </Label>
                    <select
                      id="currency-company-select"
                      data-testid="currency-company-select"
                      className={SELECT_CLASS}
                      value={activeCompany?.id ?? ""}
                      onChange={(e) => setSelectedCompanyId(e.target.value)}
                    >
                      {companies.map((company) => {
                        const label = `${company.name} (${company.code})`;
                        return (
                          <option key={company.id} value={company.id}>
                            {label}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="min-w-[220px] space-y-1.5">
                    <Label htmlFor="base-currency-select">
                      {t("settings.currencies.baseCurrency.currencyLabel")}
                    </Label>
                    <select
                      id="base-currency-select"
                      data-testid="base-currency-select"
                      className={SELECT_CLASS}
                      value={baseCurrencyDraft}
                      onChange={(e) => {
                        setBaseCurrencyDraft(e.target.value);
                        setBaseSavedNotice(false);
                      }}
                    >
                      {activeCurrencies.map((currency) => {
                        const label = `${currency.code} — ${currency.name} (${currency.symbol})`;
                        return (
                          <option key={currency.code} value={currency.code}>
                            {label}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <Button
                    type="button"
                    data-testid="save-base-currency-btn"
                    disabled={
                      updateBaseMutation.isPending ||
                      !baseCurrencyDraft ||
                      baseCurrencyDraft === activeCompany?.baseCurrencyCode
                    }
                    onClick={() => updateBaseMutation.mutate()}
                  >
                    {updateBaseMutation.isPending
                      ? t("common.saving")
                      : t("settings.currencies.baseCurrency.save")}
                  </Button>

                  {baseSavedNotice && (
                    <Badge variant="secondary" data-testid="base-currency-saved">
                      {t("settings.currencies.baseCurrency.saved")}
                    </Badge>
                  )}
                </div>
              )}

              {updateBaseMutation.isError && (
                <p role="alert" className="text-sm text-destructive">
                  {getErrorMessage(
                    updateBaseMutation.error,
                    t("settings.currencies.errors.baseSaveFailed"),
                  )}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("settings.currencies.catalog.title")}</CardTitle>
              <CardDescription>{t("settings.currencies.catalog.description")}</CardDescription>
            </CardHeader>
            <CardContent>
              {currencies.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("settings.currencies.catalog.empty")}
                </p>
              ) : (
                <div
                  role="region"
                  aria-label={t("settings.currencies.catalog.tableRegionLabel")}
                  tabIndex={0}
                  className="overflow-x-auto rounded-md border border-border"
                >
                  <table className="w-full border-collapse text-start text-sm">
                    <thead className="border-b border-border bg-muted/50 text-xs font-medium uppercase text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-4 py-3 text-start">
                          {t("settings.currencies.catalog.columns.code")}
                        </th>
                        <th scope="col" className="px-4 py-3 text-start">
                          {t("settings.currencies.catalog.columns.name")}
                        </th>
                        <th scope="col" className="px-4 py-3 text-start">
                          {t("settings.currencies.catalog.columns.symbol")}
                        </th>
                        <th scope="col" className="px-4 py-3 text-start">
                          {t("settings.currencies.catalog.columns.position")}
                        </th>
                        <th scope="col" className="px-4 py-3 text-start">
                          {t("settings.currencies.catalog.columns.decimals")}
                        </th>
                        <th scope="col" className="px-4 py-3 text-start">
                          {t("settings.currencies.catalog.columns.sample")}
                        </th>
                        <th scope="col" className="px-4 py-3 text-start">
                          {t("settings.currencies.catalog.columns.status")}
                        </th>
                        <th scope="col" className="px-4 py-3 text-end">
                          {t("settings.currencies.catalog.columns.actions")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {currencies.map((currency) => (
                        <tr
                          key={currency.code}
                          data-testid={`currency-row-${currency.code}`}
                          className="hover:bg-muted/30"
                        >
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold">
                            {currency.code}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-medium">
                            {currency.name}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono">
                            {currency.symbol}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                            {currency.symbolPosition === "before"
                              ? t("settings.currencies.symbolPosition.before")
                              : t("settings.currencies.symbolPosition.after")}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono">
                            {String(currency.decimalPlaces)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted-foreground">
                            {formatCurrencyAmount("1234.567", currency)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <Badge variant={currency.isActive ? "default" : "outline"}>
                              {currency.isActive
                                ? t("settings.currencies.status.active")
                                : t("settings.currencies.status.inactive")}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-end">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              data-testid={`toggle-currency-${currency.code}`}
                              disabled={toggleCurrencyMutation.isPending}
                              onClick={() => toggleCurrencyMutation.mutate(currency)}
                            >
                              {currency.isActive
                                ? t("settings.currencies.catalog.deactivate")
                                : t("settings.currencies.catalog.activate")}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("settings.currencies.rates.title")}</CardTitle>
              <CardDescription>
                {t("settings.currencies.rates.description", {
                  base: activeCompany?.baseCurrencyCode ?? "—",
                })}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <form
                onSubmit={handleAddRateSubmit}
                className="grid grid-cols-1 gap-4 rounded-md border border-border bg-muted/20 p-4 sm:grid-cols-4 sm:items-end"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="rate-currency-select">
                    {t("settings.currencies.rates.currencyLabel")}
                  </Label>
                  <select
                    id="rate-currency-select"
                    data-testid="rate-currency-select"
                    className={SELECT_CLASS}
                    value={rateCurrencyCode}
                    onChange={(e) => setRateCurrencyCode(e.target.value)}
                    required
                  >
                    {activeCurrencies.map((currency) => {
                      const label = `${currency.code} — ${currency.name}`;
                      return (
                        <option key={currency.code} value={currency.code}>
                          {label}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rate-date-input">
                    {t("settings.currencies.rates.dateLabel")}
                  </Label>
                  <Input
                    id="rate-date-input"
                    data-testid="rate-date-input"
                    type="date"
                    value={rateEffectiveDate}
                    onChange={(e) => setRateEffectiveDate(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rate-value-input">
                    {t("settings.currencies.rates.rateLabel")}
                  </Label>
                  <Input
                    id="rate-value-input"
                    data-testid="rate-value-input"
                    type="text"
                    inputMode="decimal"
                    placeholder="50.25"
                    value={rateValue}
                    onChange={(e) => setRateValue(e.target.value)}
                    required
                  />
                </div>

                <Button
                  type="submit"
                  data-testid="save-rate-btn"
                  disabled={upsertRateMutation.isPending || !activeCompany}
                >
                  <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
                  <span>
                    {upsertRateMutation.isPending
                      ? t("common.saving")
                      : t("settings.currencies.rates.saveRate")}
                  </span>
                </Button>
              </form>

              {rateError && (
                <p role="alert" className="text-sm text-destructive">
                  {rateError}
                </p>
              )}

              {ratesQuery.isPending && <PageLoading />}

              {ratesQuery.isSuccess && exchangeRates.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {t("settings.currencies.rates.empty")}
                </p>
              )}

              {ratesQuery.isSuccess && exchangeRates.length > 0 && (
                <div
                  role="region"
                  aria-label={t("settings.currencies.rates.tableRegionLabel")}
                  tabIndex={0}
                  className="overflow-x-auto rounded-md border border-border"
                >
                  <table className="w-full border-collapse text-start text-sm">
                    <thead className="border-b border-border bg-muted/50 text-xs font-medium uppercase text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-4 py-3 text-start">
                          {t("settings.currencies.rates.columns.currency")}
                        </th>
                        <th scope="col" className="px-4 py-3 text-start">
                          {t("settings.currencies.rates.columns.effectiveDate")}
                        </th>
                        <th scope="col" className="px-4 py-3 text-start">
                          {t("settings.currencies.rates.columns.rate")}
                        </th>
                        <th scope="col" className="px-4 py-3 text-end">
                          {t("settings.currencies.rates.columns.actions")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {exchangeRates.map((rate) => (
                        <tr
                          key={rate.id}
                          data-testid={`rate-row-${rate.currencyCode}-${rate.effectiveDate}`}
                          className="hover:bg-muted/30"
                        >
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold">
                            {rate.currencyCode}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">
                            {rate.effectiveDate}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums">
                            {rate.rate}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-end">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              data-testid={`delete-rate-${rate.id}`}
                              disabled={deleteRateMutation.isPending}
                              onClick={() => deleteRateMutation.mutate(rate.id)}
                            >
                              <Trash2
                                className="me-1 h-4 w-4 text-destructive"
                                aria-hidden="true"
                              />
                              <span>{t("settings.currencies.rates.delete")}</span>
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ArrowLeftRight className="h-5 w-5 text-primary" aria-hidden="true" />
                <span>{t("settings.currencies.converter.title")}</span>
              </CardTitle>
              <CardDescription>{t("settings.currencies.converter.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                onSubmit={handleConvertSubmit}
                className="grid grid-cols-1 gap-4 sm:grid-cols-5 sm:items-end"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="conv-amount-input">
                    {t("settings.currencies.converter.amountLabel")}
                  </Label>
                  <Input
                    id="conv-amount-input"
                    data-testid="conv-amount-input"
                    type="text"
                    inputMode="decimal"
                    value={convAmount}
                    onChange={(e) => setConvAmount(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="conv-from-select">
                    {t("settings.currencies.converter.fromLabel")}
                  </Label>
                  <select
                    id="conv-from-select"
                    data-testid="conv-from-select"
                    className={SELECT_CLASS}
                    value={convFrom}
                    onChange={(e) => setConvFrom(e.target.value)}
                    required
                  >
                    {activeCurrencies.map((currency) => (
                      <option key={currency.code} value={currency.code}>
                        {currency.code}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="conv-to-select">
                    {t("settings.currencies.converter.toLabel")}
                  </Label>
                  <select
                    id="conv-to-select"
                    data-testid="conv-to-select"
                    className={SELECT_CLASS}
                    value={convTo}
                    onChange={(e) => setConvTo(e.target.value)}
                    required
                  >
                    {activeCurrencies.map((currency) => (
                      <option key={currency.code} value={currency.code}>
                        {currency.code}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="conv-date-input">
                    {t("settings.currencies.converter.dateLabel")}
                  </Label>
                  <Input
                    id="conv-date-input"
                    data-testid="conv-date-input"
                    type="date"
                    value={convDate}
                    onChange={(e) => setConvDate(e.target.value)}
                  />
                </div>

                <Button
                  type="submit"
                  data-testid="convert-currency-btn"
                  disabled={convertMutation.isPending || !activeCompany}
                >
                  {convertMutation.isPending
                    ? t("settings.currencies.converter.converting")
                    : t("settings.currencies.converter.convert")}
                </Button>
              </form>

              {convError && (
                <p role="alert" className="text-sm text-destructive">
                  {convError}
                </p>
              )}

              {convResult && (
                <div
                  data-testid="converter-result"
                  className="rounded-md border border-border bg-muted/30 p-4"
                >
                  <p className="text-xs font-medium uppercase text-muted-foreground">
                    {t("settings.currencies.converter.resultLabel")}
                  </p>
                  <p
                    data-testid="converter-formatted-value"
                    className="mt-1 font-mono text-2xl font-semibold tabular-nums"
                  >
                    {convResult.formatted}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t("settings.currencies.converter.breakdown", {
                      date: convResult.date,
                      from: convResult.from,
                      fromRate: convResult.rateFromToBase,
                      to: convResult.to,
                      toRate: convResult.rateToToBase,
                    })}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <Dialog open={addCurrencyOpen} onOpenChange={setAddCurrencyOpen}>
        <DialogContent data-testid="add-currency-dialog">
          <DialogHeader>
            <DialogTitle>{t("settings.currencies.dialog.title")}</DialogTitle>
            <DialogDescription>{t("settings.currencies.dialog.description")}</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddCurrencySubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-currency-code">{t("settings.currencies.dialog.code")}</Label>
                <Input
                  id="new-currency-code"
                  data-testid="new-currency-code"
                  maxLength={3}
                  placeholder="KWD"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                  className="font-mono uppercase"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-currency-symbol">
                  {t("settings.currencies.dialog.symbol")}
                </Label>
                <Input
                  id="new-currency-symbol"
                  data-testid="new-currency-symbol"
                  maxLength={12}
                  placeholder="KD"
                  value={newSymbol}
                  onChange={(e) => setNewSymbol(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-currency-name">{t("settings.currencies.dialog.name")}</Label>
              <Input
                id="new-currency-name"
                data-testid="new-currency-name"
                maxLength={80}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-currency-position">
                  {t("settings.currencies.dialog.symbolPosition")}
                </Label>
                <select
                  id="new-currency-position"
                  data-testid="new-currency-position"
                  className={SELECT_CLASS}
                  value={newSymbolPos}
                  onChange={(e) => setNewSymbolPos(e.target.value as CurrencySymbolPosition)}
                >
                  <option value="before">{t("settings.currencies.symbolPosition.before")}</option>
                  <option value="after">{t("settings.currencies.symbolPosition.after")}</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-currency-decimals">
                  {t("settings.currencies.dialog.decimalPlaces")}
                </Label>
                <Input
                  id="new-currency-decimals"
                  data-testid="new-currency-decimals"
                  type="number"
                  min={0}
                  max={6}
                  value={newDecimals}
                  onChange={(e) => setNewDecimals(e.target.value)}
                  required
                />
              </div>
            </div>

            {addCurrencyError && (
              <p role="alert" className="text-sm text-destructive">
                {addCurrencyError}
              </p>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddCurrencyOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                data-testid="submit-add-currency-btn"
                disabled={createCurrencyMutation.isPending}
              >
                {createCurrencyMutation.isPending
                  ? t("common.saving")
                  : t("settings.currencies.dialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
