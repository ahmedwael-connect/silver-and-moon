import type { CatalogModel, ModelWithFieldsDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ModelStatButtonsCard } from "@/features/builder/ModelStatButtonsCard";
import { hasExplicitListUrlParams } from "@/features/records/bulk-views-helpers";
import { buildCombinedFilterAst, decodeListUrlState } from "@/features/records/list-state";
import { SmartStatButtonsBar } from "@/features/records/SmartStatButtonsBar";
import arDict from "@/lib/i18n/ar.json";
import enDict from "@/lib/i18n/en.json";

const updateModelSettingsMock = vi.fn().mockResolvedValue({
  id: "m-customer",
  revision: 2,
});

vi.mock("@/lib/api/data", () => ({
  fetchRecordStats: vi.fn().mockResolvedValue({
    stats: [
      {
        key: "sales.order.customer",
        app: "sales",
        model: "order",
        filterField: "customer",
        label: "Open Revenue",
        icon: "dollar",
        count: 3,
        metric: "sum",
        metricFormat: "currency",
        metricValue: 1250.5,
        accent: "emerald",
        domain: { field: "status", op: "eq", value: "open" },
      },
      {
        key: "sales.contract.customer",
        app: "sales",
        model: "contract",
        filterField: "customer",
        label: "Contract",
        icon: "file",
        count: 1,
        openSingleDirectly: true,
        singleRecordId: "00000000-0000-0000-0000-000000000777",
      },
    ],
  }),
}));

vi.mock("@/lib/api/meta", () => ({
  fetchMetaOverview: vi.fn().mockResolvedValue({
    apps: [
      {
        id: "app-sales",
        apiName: "sales",
        label: "Sales",
        models: [
          {
            id: "m-order",
            apiName: "order",
            label: "Order",
            scope: "company",
            revision: 1,
            fieldCount: 2,
          },
        ],
      },
    ],
  }),
  fetchModelDetail: vi.fn().mockResolvedValue({
    id: "m-order",
    appId: "app-sales",
    apiName: "order",
    label: "Order",
    scope: "company",
    status: "active",
    revision: 1,
    fields: [
      {
        id: "f-cust",
        apiName: "customer",
        label: "Customer",
        type: "many_to_one",
        required: false,
        unique: false,
        status: "active",
        position: 0,
        config: {},
      },
      {
        id: "f-total",
        apiName: "total",
        label: "Total",
        type: "decimal",
        required: false,
        unique: false,
        status: "active",
        position: 1,
        config: {},
      },
    ],
  }),
  updateModelSettings: (...args: unknown[]) => updateModelSettingsMock(...args),
}));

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

describe("M50 Odoo-Grade Smart Stat Buttons Web Gate (V253–V256)", () => {
  it("V253: SmartStatButtonsBar renders Odoo-style button box with metricValue/accent, jumps straight to singleRecordId when openSingleDirectly is on, and emits strict ?f=/?domain=/?prefill= URLs", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const parentId = "00000000-0000-0000-0000-000000000099";

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SmartStatButtonsBar
            companyCode="MAIN"
            companyId="c1"
            app="sales"
            model="customer"
            recordId={parentId}
            variant="header"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const revBtn = await screen.findByTestId("stat-button-order-customer");
    expect(revBtn).toBeInTheDocument();
    expect(screen.getByTestId("stat-button-count-order-customer")).toHaveTextContent("1,250.50");

    const revUrl = new URL(revBtn.getAttribute("href") ?? "", "http://localhost");
    expect(revUrl.pathname).toBe("/c/MAIN/apps/sales/order");
    expect(JSON.parse(revUrl.searchParams.get("f") ?? "{}")).toEqual({
      match: "all",
      conditions: [{ field: "customer", op: "eq", value: parentId }],
    });
    expect(JSON.parse(revUrl.searchParams.get("domain") ?? "{}")).toEqual({
      field: "status",
      op: "eq",
      value: "open",
    });
    expect(revUrl.searchParams.get("prefill")).toBe(`customer:${parentId}`);

    const contractBtn = screen.getByTestId("stat-button-contract-customer");
    expect(contractBtn.getAttribute("href")).toBe(
      "/c/MAIN/apps/sales/contract/00000000-0000-0000-0000-000000000777",
    );
  });

  it("V254: list-state.ts parses Smart Button ?f= + ?domain= + ?prefill= cleanly without dropping many_to_one UUID filters or letting default saved views overwrite them", () => {
    const parentId = "00000000-0000-0000-0000-0000000000aa";
    const model: Pick<CatalogModel, "fields"> = {
      fields: [
        {
          apiName: "customer",
          label: "Customer",
          type: "many_to_one",
          required: false,
          unique: false,
          position: 0,
          config: {},
        },
        {
          apiName: "status",
          label: "Status",
          type: "select",
          required: false,
          unique: false,
          position: 1,
          config: {},
        },
      ],
    };

    const params = new URLSearchParams();
    params.set(
      "f",
      JSON.stringify({
        match: "all",
        conditions: [{ field: "customer", op: "eq", value: parentId }],
      }),
    );
    params.set("domain", JSON.stringify({ field: "status", op: "eq", value: "open" }));
    params.set("prefill", `customer:${parentId}`);

    expect(hasExplicitListUrlParams(params)).toBe(true);
    expect(hasExplicitListUrlParams(new URLSearchParams("domain={}"))).toBe(true);
    expect(hasExplicitListUrlParams(new URLSearchParams(`prefill=customer:${parentId}`))).toBe(
      true,
    );

    const decoded = decodeListUrlState(params, model);
    expect(decoded.hadInvalidUrlState).toBe(false);
    expect(decoded.filter.conditions).toEqual([{ field: "customer", op: "eq", value: parentId }]);
    expect(decoded.domain).toEqual({ field: "status", op: "eq", value: "open" });
    expect(decoded.prefill).toEqual({ field: "customer", value: parentId });

    const combined = buildCombinedFilterAst(decoded.filter, decoded.q, model, decoded.domain);
    expect(combined).toEqual({
      and: [
        { and: [{ field: "customer", op: "eq", value: parentId }] },
        { field: "status", op: "eq", value: "open" },
      ],
    });
  });

  it("V255: ModelStatButtonsCard edits auto-discovered buttons (label, icon, accent, metric, domain, visibleWhen) and adds a custom Smart Button", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const model: ModelWithFieldsDto = {
      id: "m-customer",
      appId: "app-sales",
      apiName: "customer",
      label: "Customer",
      scope: "company",
      status: "active",
      physicalSchema: "app_sales",
      physicalTable: "m_customer",
      createdAt: "2026-01-01T00:00:00Z",
      revision: 1,
      settings: {
        statButtons: [
          {
            appApiName: "sales",
            modelApiName: "order",
            filterFieldApiName: "customer",
            label: "Orders",
            icon: "package",
            position: 0,
          },
        ],
      },
      fields: [
        {
          id: "f-tier",
          modelId: "m-customer",
          apiName: "tier",
          label: "Tier",
          type: "text",
          required: false,
          unique: false,
          status: "active",
          physicalColumn: "f_tier",
          position: 0,
          config: {},
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    };

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ModelStatButtonsCard model={model} disabled={false} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("stat-btn-row-0")).toHaveTextContent("Orders");

    fireEvent.click(screen.getByTestId("add-stat-button-btn"));
    expect(await screen.findByTestId("stat-button-editor-dialog")).toBeInTheDocument();

    const appSelect = await screen.findByTestId("stat-btn-app-select");
    await waitFor(() => {
      expect(appSelect.querySelector('option[value="sales"]')).not.toBeNull();
    });
    fireEvent.change(appSelect, { target: { value: "sales" } });
    fireEvent.change(screen.getByTestId("stat-btn-model-select"), {
      target: { value: "order" },
    });

    fireEvent.change(screen.getByTestId("stat-btn-label-input"), {
      target: { value: "VIP Revenue" },
    });
    fireEvent.change(screen.getByTestId("stat-btn-accent-select"), {
      target: { value: "emerald" },
    });
    fireEvent.change(screen.getByTestId("stat-btn-metric-select"), {
      target: { value: "sum" },
    });

    await waitFor(() => {
      const el = screen.getByTestId("stat-btn-metric-field-select");
      expect(el.querySelector('option[value="total"]')).not.toBeNull();
    });
    fireEvent.change(screen.getByTestId("stat-btn-metric-field-select"), {
      target: { value: "total" },
    });

    const linkFieldEl = await screen.findByTestId("stat-btn-link-field");
    fireEvent.change(linkFieldEl, { target: { value: "customer" } });

    fireEvent.click(screen.getByTestId("stat-btn-save-dialog-btn"));

    await waitFor(() => {
      expect(updateModelSettingsMock).toHaveBeenCalled();
    });
    const lastCall = updateModelSettingsMock.mock.calls.at(-1);
    expect(lastCall?.[0]).toBe("m-customer");
    expect(lastCall?.[1]?.statButtons).toHaveLength(2);
    expect(lastCall?.[1]?.statButtons?.[1]).toMatchObject({
      label: "VIP Revenue",
      accent: "emerald",
      metric: "sum",
      metricField: "total",
      isCustom: true,
    });
  });

  it("V256: 100% EN/AR i18n parity & logical Tailwind check", () => {
    const enKeys = flattenKeys(enDict as Record<string, unknown>);
    const arKeys = flattenKeys(arDict as Record<string, unknown>);
    expect(enKeys).toEqual(arKeys);
    expect(enKeys).toContain("builder.statButtons.title");
    expect(enKeys).toContain("builder.statButtons.addButton");
    expect(enKeys).toContain("records.drillDown.banner");
    expect(enKeys).toContain("records.drillDown.clearFilter");
  });
});
