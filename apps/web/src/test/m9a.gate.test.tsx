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

const SAMPLE_CONTACTS_PKG: SmappPackage = {
  formatVersion: SMAPP_FORMAT_VERSION,
  manifest: {
    apiName: "contacts",
    label: "Contacts",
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

const STARTERS_UNINSTALLED: StarterAppSummary[] = [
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
];

describe("M9a Starter Gallery Web Gate (V117-V120)", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    vi.restoreAllMocks();
  });

  it("V117: StarterAppsCard renders bundled starter apps with version, model count, dependencies, and install badge", () => {
    render(wrap(<StarterAppsCard starters={STARTERS_UNINSTALLED} onSelectPackage={vi.fn()} />));

    expect(screen.getByTestId("starter-apps-card")).toBeInTheDocument();
    expect(screen.getByText("Contacts")).toBeInTheDocument();
    expect(screen.getByText("Sales")).toBeInTheDocument();
    expect(screen.getAllByText("v1.0.0")).toHaveLength(2);
    expect(screen.getAllByText("2 models")).toHaveLength(2);
    expect(screen.getByText("Depends on: contacts")).toBeInTheDocument();
    expect(screen.getAllByText("Not installed")).toHaveLength(2);
  });

  it("V118: Clicking Plan & Install fetches starter package and invokes onSelectPackage", async () => {
    const user = userEvent.setup();
    const getSpy = vi
      .spyOn(packagesApi, "getStarterAppPackage")
      .mockResolvedValue(SAMPLE_CONTACTS_PKG);
    const onSelectPackage = vi.fn();

    render(
      wrap(<StarterAppsCard starters={STARTERS_UNINSTALLED} onSelectPackage={onSelectPackage} />),
    );

    await user.click(screen.getByTestId("starter-install-contacts"));

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith("contacts");
      expect(onSelectPackage).toHaveBeenCalledWith(SAMPLE_CONTACTS_PKG, "contacts-1.0.0.smapp");
    });
  });

  it("V119: StarterAppsCard stays enabled when contacts is missing with auto-install hint and enables Re-sync when installed", () => {
    const { rerender } = render(
      wrap(<StarterAppsCard starters={STARTERS_UNINSTALLED} onSelectPackage={vi.fn()} />),
    );

    expect(screen.getByTestId("starter-install-contacts")).toBeEnabled();
    expect(screen.getByTestId("starter-install-sales")).toBeEnabled();
    expect(
      screen.getByText("Will automatically install dependencies: contacts"),
    ).toBeInTheDocument();

    const [contactsStarter, salesStarter] = STARTERS_UNINSTALLED;
    if (!contactsStarter || !salesStarter) {
      throw new Error("Expected starter fixtures");
    }
    const withContactsInstalled: StarterAppSummary[] = [
      { ...contactsStarter, installedVersion: "1.0.0" },
      salesStarter,
    ];
    rerender(wrap(<StarterAppsCard starters={withContactsInstalled} onSelectPackage={vi.fn()} />));

    expect(screen.getByTestId("starter-install-contacts")).toHaveTextContent("Re-sync");
    expect(screen.getByTestId("starter-install-sales")).toBeEnabled();
    expect(
      screen.queryByText("Will automatically install dependencies: contacts"),
    ).not.toBeInTheDocument();
  });

  it("V120: en.json and ar.json maintain 100% key and placeholder parity for M9a starter gallery keys", () => {
    const enKeys = collectKeys(en as unknown as Record<string, unknown>);
    const arKeys = collectKeys(ar as unknown as Record<string, unknown>);
    expect(arKeys).toEqual(enKeys);

    const starterEn = en.builder.packages.starters;
    const starterAr = ar.builder.packages.starters;
    expect(Object.keys(starterAr).sort()).toEqual(Object.keys(starterEn).sort());
    expect(starterEn.installedBadge).toContain("{{version}}");
    expect(starterAr.installedBadge).toContain("{{version}}");
  });
});
