import {
  type CatalogModel,
  GlobalSearchResponseSchema,
  MAX_SEARCH_QUERY_LENGTH,
  normalizeSearchText,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRecordList } from "@/features/records/useRecordList";
import { GlobalSearchDialog } from "@/features/search/GlobalSearchDialog";
import {
  groupSearchHits,
  isGlobalSearchShortcut,
  truncateSnippet,
} from "@/features/search/search-helpers";
import * as dataApi from "@/lib/api/data";
import * as searchApi from "@/lib/api/search";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

vi.mock("@/features/companies/CompanyContext", () => ({
  useCompany: () => ({
    company: { id: "comp-1", code: "MAIN", name: "Main Co", isDefault: true },
  }),
}));

const SAMPLE_MODEL: CatalogModel = {
  apiName: "contact",
  label: "Contact",
  scope: "company",
  revision: 1,
  softDelete: false,
  displayField: "full_name",
  defaultColumns: ["full_name", "city"],
  permissions: { read: true, create: true, update: true, delete: true },
  fields: [
    {
      apiName: "full_name",
      label: "Full Name",
      type: "text",
      required: true,
      unique: false,
      position: 0,
      config: {},
    },
    {
      apiName: "city",
      label: "City",
      type: "text",
      required: false,
      unique: false,
      position: 1,
      config: {},
    },
  ],
  uiRules: [],
  actions: [],
  workflow: null,
  printTemplates: [],
};

function createTestWrapper(initialPath = "/c/MAIN"): {
  Wrapper: ({ children }: { children: ReactElement }) => ReactElement;
  queryClient: QueryClient;
} {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  function Wrapper({ children }: { children: ReactElement }): ReactElement {
    return (
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={[initialPath]}>
            <Routes>
              <Route path="*" element={children} />
            </Routes>
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>
    );
  }
  return { Wrapper, queryClient };
}

describe("M7.5j Search Contracts, Helpers & GlobalSearchDialog (V97-V100)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    void i18n.changeLanguage("en");
  });

  it("V97: normalizeSearchText & GlobalSearchResponseSchema in @erp/shared", () => {
    expect(MAX_SEARCH_QUERY_LENGTH).toBe(200);
    expect(normalizeSearchText("  أَحْمَدُ   القَاهِرَة  ")).toBe("احمد القاهره");
    expect(normalizeSearchText("إبراهيمُ وَآدمُ ٱلرحمن")).toBe("ابراهيم وادم الرحمن");
    expect(normalizeSearchText("مـحـمـد مستشفى الرؤية")).toBe("محمد مستشفي الرويه");
    expect(normalizeSearchText("Café Résumé")).toBe("cafe resume");

    const parsed = GlobalSearchResponseSchema.safeParse({
      query: "احمد",
      data: [
        {
          appApiName: "crm",
          appLabel: "CRM",
          modelApiName: "contact",
          modelLabel: "Contact",
          recordId: "11111111-1111-4111-8111-111111111111",
          displayLabel: "أحمد",
          matchedField: "full_name",
          matchedValue: "أحمد المصري",
          score: 2.0,
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("V98: search-helpers: isGlobalSearchShortcut, groupSearchHits, and truncateSnippet", () => {
    expect(
      isGlobalSearchShortcut({
        key: "k",
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
      }),
    ).toBe(true);
    expect(
      isGlobalSearchShortcut({
        key: "K",
        metaKey: false,
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
      }),
    ).toBe(true);
    expect(
      isGlobalSearchShortcut({
        key: "k",
        metaKey: false,
        ctrlKey: true,
        altKey: false,
        shiftKey: true,
      }),
    ).toBe(false);

    const groups = groupSearchHits([
      {
        appApiName: "crm",
        appLabel: "CRM",
        modelApiName: "contact",
        modelLabel: "Contact",
        recordId: "11111111-1111-4111-8111-111111111111",
        displayLabel: "Ahmed",
        matchedField: "full_name",
        matchedValue: "Ahmed",
        score: 2,
      },
      {
        appApiName: "inv",
        appLabel: "Inventory",
        modelApiName: "item",
        modelLabel: "Item",
        recordId: "22222222-2222-4222-8222-222222222222",
        displayLabel: "Pen",
        matchedField: "name",
        matchedValue: "Pen",
        score: 1.5,
      },
      {
        appApiName: "crm",
        appLabel: "CRM",
        modelApiName: "contact",
        modelLabel: "Contact",
        recordId: "33333333-3333-4333-8333-333333333333",
        displayLabel: "Sara",
        matchedField: "full_name",
        matchedValue: "Sara",
        score: 1.0,
      },
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0]?.hits).toHaveLength(2);
    expect(groups[1]?.hits).toHaveLength(1);

    expect(truncateSnippet("  hello   world  ", 20)).toBe("hello world");
    expect(truncateSnippet("abcdefghij", 6)).toBe("abcde…");
  });

  it("V99: GlobalSearchDialog opens via Ctrl+K, debounces globalSearch, groups results, and handles empty state", async () => {
    const searchSpy = vi.spyOn(searchApi, "globalSearch").mockResolvedValueOnce({
      query: "ahmed",
      data: [
        {
          appApiName: "crm",
          appLabel: "CRM",
          modelApiName: "contact",
          modelLabel: "Contact",
          recordId: "11111111-1111-4111-8111-111111111111",
          displayLabel: "Ahmed Ali",
          matchedField: "full_name",
          matchedValue: "Ahmed Ali",
          score: 2.0,
        },
      ],
    });

    const { Wrapper } = createTestWrapper();
    render(
      <Wrapper>
        <GlobalSearchDialog />
      </Wrapper>,
    );

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByTestId("global-search-input");
    const user = userEvent.setup();
    await user.type(input, "ahmed");

    await waitFor(() => {
      expect(searchSpy).toHaveBeenCalledWith("ahmed", "comp-1", 20, expect.any(AbortSignal));
    });

    expect(await screen.findByText("Ahmed Ali")).toBeInTheDocument();
    expect(screen.getByText("CRM · Contact")).toBeInTheDocument();

    // Click result closes dialog
    await user.click(screen.getByText("Ahmed Ali"));
    await waitFor(() => {
      expect(screen.queryByTestId("global-search-dialog")).not.toBeInTheDocument();
    });

    // Empty results state
    vi.spyOn(searchApi, "globalSearch").mockResolvedValueOnce({ query: "zzz", data: [] });
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const input2 = await screen.findByTestId("global-search-input");
    await user.type(input2, "zzz");
    expect(await screen.findByTestId("global-search-empty")).toBeInTheDocument();
  });

  it("V100: useRecordList passes ?q= to fetchRecordList and en.json / ar.json have 100% search key parity", async () => {
    const fetchSpy = vi.spyOn(dataApi, "fetchRecordList").mockResolvedValue({
      data: [],
      page: { limit: 25, offset: 0, hasMore: false, total: 0 },
    });

    function Probe(): ReactElement {
      useRecordList({
        companyCode: "MAIN",
        companyId: "comp-1",
        appApiName: "crm",
        model: SAMPLE_MODEL,
        visibleColumnIds: ["full_name", "city"],
        sort: [{ field: "created_at", direction: "desc" }],
        page: 1,
        size: 25,
        q: "احمد",
        filter: { match: "all", conditions: [] },
        onStaleCatalogDetected: () => undefined,
      });
      return <div />;
    }

    const { Wrapper } = createTestWrapper();
    render(
      <Wrapper>
        <Probe />
      </Wrapper>,
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          q: "احمد",
          filter: null,
        }),
        expect.any(AbortSignal),
      );
    });

    // 100% EN/AR key parity for search namespace
    const enKeys = Object.keys(en.search).sort();
    const arKeys = Object.keys(ar.search).sort();
    expect(arKeys).toEqual(enKeys);
  });
});
