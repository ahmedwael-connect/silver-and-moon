import { SMAPP_FORMAT_VERSION, type SmappPackage, type StarterAppSummary } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StarterAppsCard } from "@/features/builder/packages/StarterAppsCard";
import * as packagesApi from "@/lib/api/packages";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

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

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

function makeSamplePkg(apiName: string, label: string): SmappPackage {
  return {
    formatVersion: SMAPP_FORMAT_VERSION,
    manifest: {
      apiName,
      label,
      version: "1.0.0",
      exportedAt: "2026-12-03T00:00:00.000Z",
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

const ALL_FOUR_UNINSTALLED: StarterAppSummary[] = [
  {
    apiName: "contacts",
    label: "Contacts",
    version: "1.0.0",
    description: "CRM starter app",
    dependencies: [],
    modelCount: 2,
    installedVersion: null,
    isLocked: false,
  },
  {
    apiName: "sales",
    label: "Sales",
    version: "1.0.0",
    description: "Sales starter app",
    dependencies: [{ appApiName: "contacts", modelApiNames: ["company_account", "contact"] }],
    modelCount: 2,
    installedVersion: null,
    isLocked: false,
  },
  {
    apiName: "inventory",
    label: "Inventory",
    version: "1.0.0",
    description: "Inventory starter app",
    dependencies: [{ appApiName: "sales", modelApiNames: ["product"] }],
    modelCount: 3,
    installedVersion: null,
    isLocked: false,
  },
  {
    apiName: "accounting",
    label: "Accounting",
    version: "1.0.0",
    description: "Accounting starter app",
    dependencies: [
      { appApiName: "contacts", modelApiNames: ["company_account", "contact"] },
      { appApiName: "sales", modelApiNames: ["sales_order"] },
    ],
    modelCount: 5,
    installedVersion: null,
    isLocked: false,
  },
];

describe("M9b Starter Gallery Web Gate (V121-V124)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    vi.restoreAllMocks();
  });

  it("V121: StarterAppsCard renders all 4 starter apps in topological order with model counts and dependencies", () => {
    render(wrap(<StarterAppsCard starters={ALL_FOUR_UNINSTALLED} onSelectPackage={vi.fn()} />));

    const cards = screen.getAllByTestId(/^starter-app-/);
    expect(cards.map((el) => el.getAttribute("data-testid"))).toEqual([
      "starter-app-contacts",
      "starter-app-sales",
      "starter-app-inventory",
      "starter-app-accounting",
    ]);

    expect(screen.getByText("Inventory")).toBeInTheDocument();
    expect(screen.getByText("Accounting")).toBeInTheDocument();
    expect(screen.getByText("3 models")).toBeInTheDocument();
    expect(screen.getByText("5 models")).toBeInTheDocument();
    expect(screen.getByText("Depends on: sales")).toBeInTheDocument();
    expect(screen.getByText("Depends on: contacts, sales")).toBeInTheDocument();
  });

  it("V122: StarterAppsCard stays enabled with missing dependencies for auto-install and clears hint once installed", () => {
    const { rerender } = render(
      wrap(<StarterAppsCard starters={ALL_FOUR_UNINSTALLED} onSelectPackage={vi.fn()} />),
    );

    expect(screen.getByTestId("starter-install-contacts")).toBeEnabled();
    expect(screen.getByTestId("starter-install-sales")).toBeEnabled();
    expect(screen.getByTestId("starter-install-inventory")).toBeEnabled();
    expect(screen.getByTestId("starter-install-accounting")).toBeEnabled();
    expect(
      screen.getAllByText(/Will automatically install dependencies:/).length,
    ).toBeGreaterThanOrEqual(2);

    const withContactsAndSales: StarterAppSummary[] = ALL_FOUR_UNINSTALLED.map((s) =>
      s.apiName === "contacts" || s.apiName === "sales" ? { ...s, installedVersion: "1.0.0" } : s,
    );
    rerender(wrap(<StarterAppsCard starters={withContactsAndSales} onSelectPackage={vi.fn()} />));

    expect(screen.getByTestId("starter-install-inventory")).toBeEnabled();
    expect(screen.getByTestId("starter-install-accounting")).toBeEnabled();
    expect(screen.queryByText(/Will automatically install dependencies:/)).not.toBeInTheDocument();
  });

  it("V123: Clicking Plan & Install for inventory and accounting fetches each starter package and invokes onSelectPackage", async () => {
    const user = userEvent.setup();
    const invPkg = makeSamplePkg("inventory", "Inventory");
    const accPkg = makeSamplePkg("accounting", "Accounting");
    const getSpy = vi
      .spyOn(packagesApi, "getStarterAppPackage")
      .mockResolvedValueOnce(invPkg)
      .mockResolvedValueOnce(accPkg);
    const onSelectPackage = vi.fn();

    const withContactsAndSales: StarterAppSummary[] = ALL_FOUR_UNINSTALLED.map((s) =>
      s.apiName === "contacts" || s.apiName === "sales" ? { ...s, installedVersion: "1.0.0" } : s,
    );

    render(
      wrap(<StarterAppsCard starters={withContactsAndSales} onSelectPackage={onSelectPackage} />),
    );

    await user.click(screen.getByTestId("starter-install-inventory"));
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith("inventory");
      expect(onSelectPackage).toHaveBeenCalledWith(invPkg, "inventory-1.0.0.smapp");
    });

    await user.click(screen.getByTestId("starter-install-accounting"));
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith("accounting");
      expect(onSelectPackage).toHaveBeenCalledWith(accPkg, "accounting-1.0.0.smapp");
    });
  });

  it("V124: en.json and ar.json maintain 100% key parity for M9b", () => {
    const enKeys = collectKeys(en as unknown as Record<string, unknown>);
    const arKeys = collectKeys(ar as unknown as Record<string, unknown>);
    expect(arKeys).toEqual(enKeys);
  });
});
