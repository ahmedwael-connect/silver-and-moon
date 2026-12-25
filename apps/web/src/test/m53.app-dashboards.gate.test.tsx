import type { DashboardDto, DashboardWidget } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppDashboardsCard } from "@/features/builder/AppDashboardsCard";
import {
  buildKpiDrillDownUrl,
  DashboardWidgetCard,
} from "@/features/dashboards/DashboardWidgetCard";
import { getAppLandingPath } from "@/features/shell/circular-launcher-helpers";
import arDict from "@/lib/i18n/ar.json";
import enDict from "@/lib/i18n/en.json";

const listDashboardsMock = vi.fn();
const createDashboardMock = vi.fn();
const updateAppMock = vi.fn();

vi.mock("@/lib/api/analytics", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/analytics")>("@/lib/api/analytics");
  return {
    ...actual,
    listDashboards: (...args: unknown[]) => listDashboardsMock(...args),
    createDashboard: (...args: unknown[]) => createDashboardMock(...args),
  };
});

vi.mock("@/lib/api/meta", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/meta")>("@/lib/api/meta");
  return {
    ...actual,
    updateApp: (...args: unknown[]) => updateAppMock(...args),
  };
});

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys;
}

describe("M53 App-Scoped Dashboard Builder & Main Screen Toggle Web Gate (V265–V268)", () => {
  beforeEach(() => {
    listDashboardsMock.mockReset();
    createDashboardMock.mockReset();
    updateAppMock.mockReset();
  });

  it("V265: getAppLandingPath routes to /dashboard when defaultDashboardId is set and falls back to first model when unset", () => {
    expect(
      getAppLandingPath("acme", {
        apiName: "sales",
        defaultDashboardId: "dash_sales_home",
        models: [{ apiName: "order" }],
      }),
    ).toBe("/c/acme/apps/sales/dashboard");

    expect(
      getAppLandingPath("acme", {
        apiName: "sales",
        defaultDashboardId: null,
        models: [{ apiName: "order" }, { apiName: "customer" }],
      }),
    ).toBe("/c/acme/apps/sales/order");

    expect(
      getAppLandingPath("acme", {
        apiName: "empty_app",
        defaultDashboardId: null,
        models: [],
      }),
    ).toBe("/c/acme");
  });

  it("V266: AppDashboardsCard lists app dashboards, creates a new app-scoped dashboard, and toggles Main Screen", async () => {
    const existing: DashboardDto = {
      id: "dash_1",
      appId: "app_sales",
      name: "sales_home",
      label: "Sales Home",
      description: "Main KPI overview",
      widgets: [],
      allowedRoles: [],
      enabled: true,
      revision: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: "2026-12-25T00:00:00.000Z",
      updatedAt: "2026-12-25T00:00:00.000Z",
    };

    listDashboardsMock.mockResolvedValue({ dashboards: [existing] });
    updateAppMock.mockResolvedValue({
      id: "app_sales",
      apiName: "sales",
      label: "Sales",
      version: "1.0.0",
      physicalSchema: "sm_app_sales",
      defaultDashboardId: "dash_1",
      createdAt: "2026-12-25T00:00:00.000Z",
    });
    createDashboardMock.mockResolvedValue({
      ...existing,
      id: "dash_2",
      name: "pipeline",
      label: "Pipeline",
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AppDashboardsCard appId="app_sales" defaultDashboardId={null} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("app-dashboard-row-sales_home")).toBeInTheDocument();
    });
    expect(listDashboardsMock).toHaveBeenCalledWith("app_sales");

    fireEvent.click(screen.getByTestId("app-dashboard-main-toggle-sales_home"));
    await waitFor(() => {
      expect(updateAppMock).toHaveBeenCalledWith("app_sales", { defaultDashboardId: "dash_1" });
    });

    fireEvent.click(screen.getByTestId("app-dashboard-new-btn"));
    fireEvent.change(screen.getByTestId("app-dashboard-name-input"), {
      target: { value: "pipeline" },
    });
    fireEvent.change(screen.getByTestId("app-dashboard-label-input"), {
      target: { value: "Pipeline" },
    });
    fireEvent.click(screen.getByTestId("app-dashboard-create-submit"));

    await waitFor(() => {
      expect(createDashboardMock).toHaveBeenCalledWith({
        appId: "app_sales",
        name: "pipeline",
        label: "Pipeline",
        description: null,
        enabled: true,
        widgets: [],
        allowedRoles: [],
      });
    });
  });

  it("V267: DashboardWidgetCard KPI click-to-drill-down builds filtered list URL with ?domain=...", () => {
    const filter = { field: "state", op: "eq" as const, value: "confirmed" };
    const widget: DashboardWidget = {
      id: "w_kpi_orders",
      type: "kpi",
      title: "Confirmed Orders",
      appApiName: "sales",
      modelApiName: "order",
      metric: { fn: "count", alias: "total_orders" },
      query: { filter },
    };

    const expectedUrl = `/c/acme/apps/sales/order?domain=${encodeURIComponent(JSON.stringify(filter))}`;
    expect(buildKpiDrillDownUrl("acme", widget)).toBe(expectedUrl);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <DashboardWidgetCard
            widget={widget}
            companyId="comp_1"
            companyCode="acme"
            initialData={{ rows: [{ total_orders: 42 }], totalGroups: 1 }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const link = screen.getByTestId("dashboard-kpi-link-w_kpi_orders");
    expect(link).toHaveAttribute("href", expectedUrl);
  });

  it("V268: 100% EN/AR i18n parity for M53 dashboard keys", () => {
    const enCard = (enDict.dashboards as Record<string, unknown>).appCard as Record<
      string,
      unknown
    >;
    const arCard = (arDict.dashboards as Record<string, unknown>).appCard as Record<
      string,
      unknown
    >;
    expect(collectKeys(enCard).sort()).toEqual(collectKeys(arCard).sort());

    const enDash = (enDict.dashboards as Record<string, unknown>).appDashboard as Record<
      string,
      unknown
    >;
    const arDash = (arDict.dashboards as Record<string, unknown>).appDashboard as Record<
      string,
      unknown
    >;
    expect(collectKeys(enDash).sort()).toEqual(collectKeys(arDash).sort());
  });
});
