import {
  type CatalogField,
  SMAPP_FORMAT_VERSION,
  type SmappPackage,
  type StarterAppSummary,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type InstallableAppItem,
  resolveInstallChain,
} from "@/features/builder/packages/dependency-resolver";
import { StarterAppsCard } from "@/features/builder/packages/StarterAppsCard";
import { StarterInstallModal } from "@/features/builder/packages/StarterInstallModal";
import { FIELD_WIDGETS } from "@/features/records/field-widgets";
import * as packagesApi from "@/lib/api/packages";
import { i18n } from "@/lib/i18n";
import {
  loadPinnedViews,
  loadRecentRecords,
  pushRecentRecord,
  togglePinnedView,
} from "@/lib/workbench-prefs";

function wrap(ui: ReactElement): ReactElement {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function makePkg(apiName: string, label: string): SmappPackage {
  return {
    formatVersion: SMAPP_FORMAT_VERSION,
    manifest: {
      apiName,
      label,
      version: "1.0.0",
      exportedAt: "2026-12-27T00:00:00.000Z",
      dependencies: [],
    },
    models: [],
    sequences: [],
    workflows: [],
    rules: [],
    scripts: [],
    actions: [],
    wizards: [],
    printTemplates: [],
    dashboards: [],
    schedules: [],
  };
}

describe("M76 Live Platform UX & Integrity Fixes Web Gate (V319-V321)", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await i18n.changeLanguage("en");
    vi.restoreAllMocks();
  });

  it("V319: Multi-DB workbench-prefs isolates erp_dev vs Techno with same MAIN companyCode and ignores legacy unscoped keys", () => {
    window.localStorage.setItem(
      "erp:recentRecords:MAIN",
      JSON.stringify([
        {
          recordId: "legacy-1",
          appApiName: "sales",
          appLabel: "Sales",
          modelApiName: "order",
          modelLabel: "Order",
          displayName: "LEGACY-ORDER",
          viewedAt: "2026-01-01T00:00:00.000Z",
        },
      ]),
    );
    window.localStorage.setItem(
      "erp:pinnedViews:MAIN",
      JSON.stringify([
        {
          id: "legacy-view",
          appApiName: "sales",
          modelApiName: "order",
          modelLabel: "Order",
          name: "Legacy View",
          search: "",
        },
      ]),
    );

    expect(loadRecentRecords("MAIN", "erp_dev")).toEqual([]);
    expect(loadRecentRecords("MAIN", "Techno")).toEqual([]);
    expect(loadPinnedViews("MAIN", "erp_dev")).toEqual([]);
    expect(loadPinnedViews("MAIN", "Techno")).toEqual([]);

    pushRecentRecord(
      "MAIN",
      {
        recordId: "dev-1",
        appApiName: "sales",
        appLabel: "Sales",
        modelApiName: "order",
        modelLabel: "Order",
        displayName: "SO-DEV-001",
      },
      "erp_dev",
    );
    pushRecentRecord(
      "MAIN",
      {
        recordId: "tech-1",
        appApiName: "sales",
        appLabel: "Sales",
        modelApiName: "order",
        modelLabel: "Order",
        displayName: "SO-TECH-999",
      },
      "Techno",
    );

    togglePinnedView(
      "MAIN",
      {
        id: "dev-view",
        appApiName: "sales",
        modelApiName: "order",
        modelLabel: "Order",
        name: "Dev Open Orders",
        search: "?status=open",
      },
      "erp_dev",
    );

    expect(loadRecentRecords("MAIN", "erp_dev").map((r) => r.displayName)).toEqual(["SO-DEV-001"]);
    expect(loadRecentRecords("MAIN", "Techno").map((r) => r.displayName)).toEqual(["SO-TECH-999"]);
    expect(loadPinnedViews("MAIN", "erp_dev").map((v) => v.id)).toEqual(["dev-view"]);
    expect(loadPinnedViews("MAIN", "Techno")).toEqual([]);
    expect(window.localStorage.getItem("erp:erp_dev:recentRecords:MAIN")).toContain("SO-DEV-001");
    expect(window.localStorage.getItem("erp:Techno:recentRecords:MAIN")).toContain("SO-TECH-999");
  });

  it("V320: StarterAppsCard stays enabled with missing deps and StarterInstallModal resolves transitive topological order and installs sequentially", async () => {
    const chainCatalog: InstallableAppItem[] = [
      { apiName: "contacts", label: "Contacts", version: "1.0.0", dependsOn: [], installed: true },
      {
        apiName: "products",
        label: "Products",
        version: "1.0.0",
        dependsOn: ["contacts"],
        installed: false,
      },
      {
        apiName: "sales",
        label: "Sales",
        version: "1.0.0",
        dependsOn: ["products"],
        installed: false,
      },
      {
        apiName: "accounting",
        label: "Accounting",
        version: "1.0.0",
        dependsOn: ["sales"],
        installed: false,
      },
      {
        apiName: "inventory",
        label: "Inventory",
        version: "1.0.0",
        dependsOn: ["accounting"],
        installed: false,
      },
    ];

    const resolved = resolveInstallChain("inventory", chainCatalog);
    expect(resolved.hasCycle).toBe(false);
    expect(resolved.missingDeps).toEqual([]);
    expect(resolved.steps.map((s) => s.item.apiName)).toEqual([
      "contacts",
      "products",
      "sales",
      "accounting",
      "inventory",
    ]);

    const installedOrder: string[] = [];
    const onInstallItem = vi.fn(
      async (item: InstallableAppItem, onPhase: (p: "planning" | "installing") => void) => {
        onPhase("planning");
        onPhase("installing");
        installedOrder.push(item.apiName);
      },
    );
    const onComplete = vi.fn();
    const user = userEvent.setup();

    const { unmount } = render(
      wrap(
        <StarterInstallModal
          open={true}
          onOpenChange={vi.fn()}
          target={chainCatalog[4] ?? null}
          catalog={chainCatalog}
          onInstallItem={onInstallItem}
          onComplete={onComplete}
        />,
      ),
    );

    const chainList = screen.getByTestId("starter-install-chain");
    const stepItems = within(chainList).getAllByRole("listitem");
    expect(stepItems).toHaveLength(5);
    expect(stepItems[0]).toHaveTextContent("Contacts");
    expect(stepItems[1]).toHaveTextContent("Products");
    expect(stepItems[2]).toHaveTextContent("Sales");
    expect(stepItems[3]).toHaveTextContent("Accounting");
    expect(stepItems[4]).toHaveTextContent("Inventory");

    expect(screen.getByTestId("install-step-status-contacts")).toHaveTextContent("Installed");
    expect(screen.getByTestId("install-step-status-products")).toHaveTextContent("Will install");
    expect(screen.getByTestId("install-step-status-inventory")).toHaveTextContent("Will install");

    await user.click(screen.getByTestId("starter-install-confirm-btn"));

    await waitFor(() => {
      expect(installedOrder).toEqual(["products", "sales", "accounting", "inventory"]);
      expect(onComplete).toHaveBeenCalledWith(["products", "sales", "accounting", "inventory"]);
      expect(screen.getByTestId("starter-install-success")).toBeInTheDocument();
    });

    unmount();

    // Also verify StarterAppsCard opens the modal directly with enabled button when deps are missing
    const starters: StarterAppSummary[] = [
      {
        apiName: "contacts",
        label: "Contacts",
        version: "1.0.0",
        description: "CRM",
        dependencies: [],
        modelCount: 2,
        installedVersion: null,
        isLocked: false,
      },
      {
        apiName: "sales",
        label: "Sales",
        version: "1.0.0",
        description: "Sales",
        dependencies: [{ appApiName: "contacts", modelApiNames: ["contact"] }],
        modelCount: 3,
        installedVersion: null,
        isLocked: false,
      },
    ];
    vi.spyOn(packagesApi, "getStarterAppPackage").mockImplementation(async (name) =>
      makePkg(name, name),
    );

    render(wrap(<StarterAppsCard starters={starters} />));
    const salesBtn = screen.getByTestId("starter-install-sales");
    expect(salesBtn).toBeEnabled();
    await user.click(salesBtn);

    await waitFor(() => {
      expect(screen.getAllByTestId("starter-install-modal").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("V321: Read-only auto-sequence field renders disabled with Auto-generated placeholder on create form", () => {
    const seqField: CatalogField = {
      apiName: "number",
      label: "Invoice Number",
      type: "text",
      required: false,
      unique: true,
      position: 0,
      config: {},
      readonly: true,
      autoSequence: true,
    };

    const TextWidget = FIELD_WIDGETS.text;
    render(
      wrap(
        <TextWidget
          id="field-number"
          field={seqField}
          value=""
          onChange={vi.fn()}
          onBlur={vi.fn()}
          disabled={false}
          hasError={false}
          companyCode="MAIN"
          companyId="00000000-0000-0000-0000-000000000001"
          resolveTargetModel={() => undefined}
          t={i18n.t.bind(i18n)}
        />,
      ),
    );

    const input = screen.getByTestId("widget-number");
    expect(input).toBeDisabled();
    expect(input).toHaveAttribute("readonly");
    expect(input).toHaveAttribute("placeholder", "Auto-generated");
  });
});
