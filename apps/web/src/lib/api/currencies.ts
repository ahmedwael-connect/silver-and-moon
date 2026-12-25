import {
  type ConvertCurrencyInput,
  type ConvertCurrencyResult,
  ConvertCurrencyResultSchema,
  type CreateCurrencyInput,
  type CurrencyDto,
  CurrencyDtoSchema,
  type ExchangeRateDto,
  ExchangeRateDtoSchema,
  type RuntimeCurrenciesResponse,
  RuntimeCurrenciesResponseSchema,
  type UpdateCurrencyInput,
  type UpsertExchangeRateInput,
} from "@erp/shared";
import { z } from "zod";
import { apiRequest } from "./client";

const CurrencyEnvelopeSchema = z.object({
  data: CurrencyDtoSchema,
});

const CurrencyListEnvelopeSchema = z.object({
  data: z.array(CurrencyDtoSchema),
});

const ExchangeRateEnvelopeSchema = z.object({
  data: ExchangeRateDtoSchema,
});

const ExchangeRateListEnvelopeSchema = z.object({
  data: z.array(ExchangeRateDtoSchema),
});

function companyHeaders(companyId: string): Record<string, string> {
  return { "X-Company-Id": companyId };
}

export async function listAdminCurrencies(signal?: AbortSignal): Promise<CurrencyDto[]> {
  const res = await apiRequest("/admin/currencies", {
    schema: CurrencyListEnvelopeSchema,
    ...(signal ? { signal } : {}),
  });
  return res.data;
}

export async function createAdminCurrency(input: CreateCurrencyInput): Promise<CurrencyDto> {
  const res = await apiRequest("/admin/currencies", {
    method: "POST",
    body: input,
    schema: CurrencyEnvelopeSchema,
  });
  return res.data;
}

export async function updateAdminCurrency(
  code: string,
  input: UpdateCurrencyInput,
): Promise<CurrencyDto> {
  const res = await apiRequest(`/admin/currencies/${encodeURIComponent(code.toUpperCase())}`, {
    method: "PATCH",
    body: input,
    schema: CurrencyEnvelopeSchema,
  });
  return res.data;
}

export async function listExchangeRates(
  companyId: string,
  currencyCode?: string,
  signal?: AbortSignal,
): Promise<ExchangeRateDto[]> {
  const qs = new URLSearchParams();
  if (currencyCode && currencyCode.trim().length > 0) {
    qs.set("currencyCode", currencyCode.trim().toUpperCase());
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  const res = await apiRequest(`/admin/exchange-rates${suffix}`, {
    headers: companyHeaders(companyId),
    schema: ExchangeRateListEnvelopeSchema,
    ...(signal ? { signal } : {}),
  });
  return res.data;
}

export async function upsertExchangeRate(
  companyId: string,
  input: UpsertExchangeRateInput,
): Promise<ExchangeRateDto> {
  const res = await apiRequest("/admin/exchange-rates", {
    method: "POST",
    headers: companyHeaders(companyId),
    body: input,
    schema: ExchangeRateEnvelopeSchema,
  });
  return res.data;
}

export async function deleteExchangeRate(companyId: string, rateId: string): Promise<void> {
  await apiRequest(`/admin/exchange-rates/${encodeURIComponent(rateId)}`, {
    method: "DELETE",
    headers: companyHeaders(companyId),
  });
}

export async function fetchRuntimeCurrencies(
  companyId: string,
  signal?: AbortSignal,
): Promise<RuntimeCurrenciesResponse> {
  return apiRequest("/currencies", {
    headers: companyHeaders(companyId),
    schema: RuntimeCurrenciesResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function convertCurrency(
  companyId: string,
  input: ConvertCurrencyInput,
): Promise<ConvertCurrencyResult> {
  return apiRequest("/currencies/convert", {
    method: "POST",
    headers: companyHeaders(companyId),
    body: input,
    schema: ConvertCurrencyResultSchema,
  });
}
