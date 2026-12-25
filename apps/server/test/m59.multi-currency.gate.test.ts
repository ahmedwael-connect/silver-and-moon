import type {
  CatalogResponse,
  CompanyDto,
  ConvertCurrencyResult,
  CurrencyDto,
  ExchangeRateDto,
  RuntimeCurrenciesResponse,
  ScriptDto,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m59-admin-01";
const USER_TOKEN = "test-only-dev-api-token-m59-user-02";
const USER_ID = "59a00001-1111-4111-8111-111111111111";

describe("M59 Multi-Currency & Exchange Rates Engine (D288–D295)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let companyAId = "";
  let companyBId = "";
  let appId = "";
  let modelId = "";
  let scriptId = "";

  const authAdmin = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  const authUser = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${USER_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        {
          id: USER_ID,
          roles: ["m59_viewer"],
          token: USER_TOKEN,
        },
      ],
    });
    await app.ready();

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: authAdmin(),
    });
    expect(companiesRes.statusCode).toBe(200);
    const companies = (companiesRes.json() as { data: CompanyDto[] }).data;
    const main = companies.find((c) => c.code === "MAIN") ?? companies[0];
    expect(main).toBeDefined();
    companyAId = main?.id ?? "";

    const createBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: authAdmin(),
      payload: { name: "Gulf Branch", code: "GULF" },
    });
    expect(createBRes.statusCode).toBe(201);
    companyBId = (createBRes.json() as { data: CompanyDto }).data.id;

    // Create a simple app & model for LunarScript testing
    const createAppRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: authAdmin(),
      payload: { apiName: "m59_fx", label: "M59 FX" },
    });
    expect(createAppRes.statusCode).toBe(201);
    appId = (createAppRes.json() as { id: string }).id;

    const createModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "fx_quote",
        label: "FX Quote",
        scope: "company",
        fields: [
          { apiName: "label", label: "Label", type: "text", required: true },
          {
            apiName: "amount",
            label: "Amount",
            type: "decimal",
            config: { precision: 18, scale: 2 },
          },
        ],
      },
    });
    expect(createModelRes.statusCode).toBe(201);
    modelId = (createModelRes.json() as { id: string }).id;

    for (const perm of [
      { role: "admin", canRead: true, canCreate: true, canUpdate: true, canDelete: true },
      {
        role: "m59_viewer",
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    ]) {
      const permRes = await app.inject({
        method: "PUT",
        url: "/meta/permissions",
        headers: authAdmin(),
        payload: { ...perm, modelId },
      });
      expect(permRes.statusCode).toBe(200);
    }
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D288: Migration 041 seeds 12 ISO currencies, defaults base currency to EGP, supports admin CRUD and blocks deactivating base currency", async () => {
    const listRes = await app.inject({
      method: "GET",
      url: "/admin/currencies",
      headers: authAdmin(),
    });
    expect(listRes.statusCode).toBe(200);
    const list = (listRes.json() as { data: CurrencyDto[] }).data;
    expect(list.length).toBe(12);
    const codes = list.map((c) => c.code);
    for (const expected of [
      "EGP",
      "SAR",
      "AED",
      "USD",
      "EUR",
      "GBP",
      "KWD",
      "QAR",
      "BHD",
      "OMR",
      "JOD",
      "TRY",
    ]) {
      expect(codes).toContain(expected);
    }

    const kwd = list.find((c) => c.code === "KWD");
    expect(kwd?.decimalPlaces).toBe(3);
    expect(kwd?.symbolPosition).toBe("after");

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: authAdmin(),
    });
    const companies = (companiesRes.json() as { data: CompanyDto[] }).data;
    expect(companies.find((c) => c.id === companyAId)?.baseCurrencyCode).toBe("EGP");

    // Admin creates custom currency
    const createRes = await app.inject({
      method: "POST",
      url: "/admin/currencies",
      headers: authAdmin(),
      payload: {
        code: "chf",
        name: "Swiss Franc",
        symbol: "CHF",
        symbolPosition: "before",
        decimalPlaces: 2,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = (createRes.json() as { data: CurrencyDto }).data;
    expect(created.code).toBe("CHF");
    expect(created.isActive).toBe(true);

    // Update currency
    const patchRes = await app.inject({
      method: "PATCH",
      url: "/admin/currencies/CHF",
      headers: authAdmin(),
      payload: { name: "Swiss Franc (Updated)", isActive: false },
    });
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.json() as { data: CurrencyDto }).data.isActive).toBe(false);

    // Re-activate CHF for later safety
    await app.inject({
      method: "PATCH",
      url: "/admin/currencies/CHF",
      headers: authAdmin(),
      payload: { isActive: true },
    });

    // Block deactivating EGP while it is a company's base currency
    const deactivateBaseRes = await app.inject({
      method: "PATCH",
      url: "/admin/currencies/EGP",
      headers: authAdmin(),
      payload: { isActive: false },
    });
    expect(deactivateBaseRes.statusCode).toBe(409);
    expect((deactivateBaseRes.json() as { error: { code: string } }).error.code).toBe(
      "CURRENCY_IN_USE",
    );
  });

  it("D289: Per-company dated exchange rates support upsert, list, delete with strict company isolation", async () => {
    const upsert1 = await app.inject({
      method: "POST",
      url: "/admin/exchange-rates",
      headers: authAdmin(companyAId),
      payload: { currencyCode: "USD", effectiveDate: "2026-01-01", rate: "48.50" },
    });
    expect(upsert1.statusCode).toBe(201);
    const rate1 = (upsert1.json() as { data: ExchangeRateDto }).data;
    expect(rate1.companyId).toBe(companyAId);
    expect(Number(rate1.rate)).toBe(48.5);

    // Upsert same date updates rate
    const upsert2 = await app.inject({
      method: "POST",
      url: "/admin/exchange-rates",
      headers: authAdmin(companyAId),
      payload: { currencyCode: "USD", effectiveDate: "2026-01-01", rate: 50 },
    });
    expect(upsert2.statusCode).toBe(201);
    expect((upsert2.json() as { data: ExchangeRateDto }).data.rate).toBe("50.00000000");

    // Add a later rate for companyA
    const upsertLater = await app.inject({
      method: "POST",
      url: "/admin/exchange-rates",
      headers: authAdmin(companyAId),
      payload: { currencyCode: "USD", effectiveDate: "2026-02-01", rate: "52.00" },
    });
    expect(upsertLater.statusCode).toBe(201);

    // Company B has no USD rates yet
    const listB = await app.inject({
      method: "GET",
      url: "/admin/exchange-rates",
      headers: authAdmin(companyBId),
    });
    expect(listB.statusCode).toBe(200);
    expect((listB.json() as { data: ExchangeRateDto[] }).data).toHaveLength(0);

    // Company B cannot delete company A's rate
    const crossDelete = await app.inject({
      method: "DELETE",
      url: `/admin/exchange-rates/${rate1.id}`,
      headers: authAdmin(companyBId),
    });
    expect(crossDelete.statusCode).toBe(404);

    // Delete from company A succeeds
    const tempRateRes = await app.inject({
      method: "POST",
      url: "/admin/exchange-rates",
      headers: authAdmin(companyAId),
      payload: { currencyCode: "TRY", effectiveDate: "2026-01-05", rate: "1.50" },
    });
    const tempId = (tempRateRes.json() as { data: ExchangeRateDto }).data.id;
    const delRes = await app.inject({
      method: "DELETE",
      url: `/admin/exchange-rates/${tempId}`,
      headers: authAdmin(companyAId),
    });
    expect(delRes.statusCode).toBe(204);
  });

  it("D290: Effective-date lookup returns latest rate <= date, 1.00000000 for base, and 404 when missing", async () => {
    // Before 2026-01-01 -> missing USD rate
    const missingRes = await app.inject({
      method: "POST",
      url: "/currencies/convert",
      headers: authUser(companyAId),
      payload: { amount: "100", from: "USD", to: "EGP", date: "2025-12-31" },
    });
    expect(missingRes.statusCode).toBe(404);
    expect((missingRes.json() as { error: { code: string } }).error.code).toBe(
      "EXCHANGE_RATE_NOT_FOUND",
    );

    // On 2026-01-15 -> uses 2026-01-01 rate (50.00000000)
    const janRes = await app.inject({
      method: "POST",
      url: "/currencies/convert",
      headers: authUser(companyAId),
      payload: { amount: "10", from: "USD", date: "2026-01-15" },
    });
    expect(janRes.statusCode).toBe(200);
    const jan = janRes.json() as ConvertCurrencyResult;
    expect(jan.rateFromToBase).toBe("50.00000000");
    expect(jan.rateToToBase).toBe("1.00000000");
    expect(jan.convertedAmount).toBe("500.00");

    // Base-to-base always returns 1.00000000
    const baseRes = await app.inject({
      method: "POST",
      url: "/currencies/convert",
      headers: authUser(companyAId),
      payload: { amount: "123.45", from: "EGP", to: "EGP", date: "2025-01-01" },
    });
    expect(baseRes.statusCode).toBe(200);
    const base = baseRes.json() as ConvertCurrencyResult;
    expect(base.rateFromToBase).toBe("1.00000000");
    expect(base.convertedAmount).toBe("123.45");
  });

  it("D291: Exact Decimal cross-currency conversion (USD -> EUR via EGP) and KWD 3-decimal precision", async () => {
    // 1 EUR = 55 EGP, 1 KWD = 160 EGP on 2026-02-01 (USD = 52 EGP)
    await app.inject({
      method: "POST",
      url: "/admin/exchange-rates",
      headers: authAdmin(companyAId),
      payload: { currencyCode: "EUR", effectiveDate: "2026-02-01", rate: "55.00" },
    });
    await app.inject({
      method: "POST",
      url: "/admin/exchange-rates",
      headers: authAdmin(companyAId),
      payload: { currencyCode: "KWD", effectiveDate: "2026-02-01", rate: "160.00" },
    });

    // 100 USD * 52 / 55 = 5200 / 55 = 94.545454... -> 94.55 EUR
    const usdToEurRes = await app.inject({
      method: "POST",
      url: "/currencies/convert",
      headers: authUser(companyAId),
      payload: { amount: "100", from: "USD", to: "EUR", date: "2026-02-01" },
    });
    expect(usdToEurRes.statusCode).toBe(200);
    const usdToEur = usdToEurRes.json() as ConvertCurrencyResult;
    expect(usdToEur.convertedAmount).toBe("94.55");
    expect(usdToEur.formatted).toBe("€94.55");

    // 100 USD * 52 / 160 = 5200 / 160 = 32.5 -> 32.500 KWD
    const usdToKwdRes = await app.inject({
      method: "POST",
      url: "/currencies/convert",
      headers: authUser(companyAId),
      payload: { amount: "100", from: "USD", to: "KWD", date: "2026-02-01" },
    });
    expect(usdToKwdRes.statusCode).toBe(200);
    const usdToKwd = usdToKwdRes.json() as ConvertCurrencyResult;
    expect(usdToKwd.convertedAmount).toBe("32.500");
    expect(usdToKwd.formatted).toBe("32.500 KD");
  });

  it("D292: PATCH /admin/companies/:id updates baseCurrencyCode and /catalog + GET /currencies reflect it", async () => {
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/admin/companies/${companyBId}`,
      headers: authAdmin(),
      payload: { baseCurrencyCode: "SAR" },
    });
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.json() as { data: CompanyDto }).data.baseCurrencyCode).toBe("SAR");

    const catalogRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: authUser(companyBId),
    });
    expect(catalogRes.statusCode).toBe(200);
    const catalog = catalogRes.json() as CatalogResponse;
    expect(catalog.baseCurrencyCode).toBe("SAR");
    expect(Array.isArray(catalog.currencies)).toBe(true);
    expect(catalog.currencies?.some((c) => c.code === "SAR")).toBe(true);

    const runtimeRes = await app.inject({
      method: "GET",
      url: "/currencies",
      headers: authUser(companyBId),
    });
    expect(runtimeRes.statusCode).toBe(200);
    const runtime = runtimeRes.json() as RuntimeCurrenciesResponse;
    expect(runtime.baseCurrencyCode).toBe("SAR");
  });

  it("D293: LunarScript currency.base(), currency.rate(), currency.convert() work in action scripts and dry-run", async () => {
    const createScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: authAdmin(),
      payload: {
        appId,
        modelId,
        name: "m59_fx_check",
        label: "FX Check",
        trigger: "action",
        sourceTs: `
          const base = currency.base();
          const usdRate = currency.rate("USD", "2026-02-01");
          const converted = currency.convert("100", "USD", "KWD", "2026-02-01");
          return { base, usdRate, convertedAmount: converted.convertedAmount, formatted: converted.formatted };
        `,
      },
    });
    expect(createScriptRes.statusCode).toBe(201);
    scriptId = (createScriptRes.json() as ScriptDto).id;

    // Dry-run executes read-only currency SDK calls
    const dryRunRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${scriptId}/test`,
      headers: authAdmin(companyAId),
      payload: { record: { label: "test" }, companyId: companyAId },
    });
    expect(dryRunRes.statusCode).toBe(200);
    const dryRun = dryRunRes.json() as {
      status: string;
      result: { base: string; usdRate: string; convertedAmount: string; formatted: string };
    };
    expect(dryRun.status).toBe("ok");
    expect(dryRun.result.base).toBe("EGP");
    expect(dryRun.result.usdRate).toBe("52.00000000");
    expect(dryRun.result.convertedAmount).toBe("32.500");
    expect(dryRun.result.formatted).toBe("32.500 KD");
  });

  it("D294: RBAC denies non-admin on /admin/currencies & /admin/exchange-rates while allowing runtime endpoints", async () => {
    const adminList = await app.inject({
      method: "GET",
      url: "/admin/currencies",
      headers: authUser(companyAId),
    });
    expect(adminList.statusCode).toBe(403);

    const adminCreate = await app.inject({
      method: "POST",
      url: "/admin/currencies",
      headers: authUser(companyAId),
      payload: { code: "JPY", name: "Yen", symbol: "¥", decimalPlaces: 0 },
    });
    expect(adminCreate.statusCode).toBe(403);

    const adminRates = await app.inject({
      method: "GET",
      url: "/admin/exchange-rates",
      headers: authUser(companyAId),
    });
    expect(adminRates.statusCode).toBe(403);

    const runtimeList = await app.inject({
      method: "GET",
      url: "/currencies",
      headers: authUser(companyAId),
    });
    expect(runtimeList.statusCode).toBe(200);
  });

  it("D295: Validation rejects invalid currency code, rate <= 0, negative decimalPlaces, and unknown currency", async () => {
    const badCode = await app.inject({
      method: "POST",
      url: "/admin/currencies",
      headers: authAdmin(),
      payload: { code: "US", name: "Bad", symbol: "$" },
    });
    expect(badCode.statusCode).toBe(400);

    const badDecimals = await app.inject({
      method: "POST",
      url: "/admin/currencies",
      headers: authAdmin(),
      payload: { code: "JPY", name: "Yen", symbol: "¥", decimalPlaces: -1 },
    });
    expect(badDecimals.statusCode).toBe(400);

    const badRateZero = await app.inject({
      method: "POST",
      url: "/admin/exchange-rates",
      headers: authAdmin(companyAId),
      payload: { currencyCode: "USD", effectiveDate: "2026-03-01", rate: "0" },
    });
    expect(badRateZero.statusCode).toBe(400);

    const badRateNeg = await app.inject({
      method: "POST",
      url: "/admin/exchange-rates",
      headers: authAdmin(companyAId),
      payload: { currencyCode: "USD", effectiveDate: "2026-03-01", rate: "-5.2" },
    });
    expect(badRateNeg.statusCode).toBe(400);

    const unknownCurrencyRate = await app.inject({
      method: "POST",
      url: "/admin/exchange-rates",
      headers: authAdmin(companyAId),
      payload: { currencyCode: "ZZZ", effectiveDate: "2026-03-01", rate: "10" },
    });
    expect(unknownCurrencyRate.statusCode).toBe(404);
  });
});
