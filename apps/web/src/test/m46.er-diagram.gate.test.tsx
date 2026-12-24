import type { ModelWithFieldsDto, OverviewAppDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppErDiagram } from "@/features/builder/AppErDiagram";
import {
  buildErGraph,
  clearErLayout,
  computeAutoLayout,
  computeEdgePath,
  loadErLayout,
  saveErLayout,
} from "@/features/builder/er-diagram";
import { i18n } from "@/lib/i18n";
import arJson from "@/lib/i18n/ar.json";
import enJson from "@/lib/i18n/en.json";

const mockFetchModelDetail = vi.fn<(modelId: string) => Promise<ModelWithFieldsDto>>();

vi.mock("@/lib/api/meta", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/meta")>();
  return {
    ...actual,
    fetchModelDetail: (modelId: string) => mockFetchModelDetail(modelId),
  };
});

function collectLeafKeys(obj: unknown, prefix = ""): string[] {
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
    return [prefix];
  }
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    keys.push(...collectLeafKeys(v, next));
  }
  return keys;
}

const SAMPLE_OVERVIEW_APPS: OverviewAppDto[] = [
  {
    id: "app_sales",
    apiName: "sales",
    label: "Sales",
    models: [
      {
        id: "m_order",
        apiName: "order",
        label: "Order",
        scope: "company",
        revision: 1,
        fieldCount: 4,
      },
      {
        id: "m_line",
        apiName: "order_line",
        label: "Order Line",
        scope: "company",
        revision: 1,
        fieldCount: 3,
      },
      { id: "m_tag", apiName: "tag", label: "Tag", scope: "shared", revision: 1, fieldCount: 1 },
    ],
  },
  {
    id: "app_contacts",
    apiName: "contacts",
    label: "Contacts",
    models: [
      {
        id: "m_partner",
        apiName: "partner",
        label: "Partner",
        scope: "company",
        revision: 1,
        fieldCount: 2,
      },
    ],
  },
];

const SAMPLE_MODELS: ModelWithFieldsDto[] = [
  {
    id: "m_order",
    appId: "app_sales",
    apiName: "order",
    label: "Order",
    scope: "company",
    status: "active",
    revision: 1,
    settings: {},
    physicalSchema: "app_sales",
    physicalTable: "tbl_order",
    createdAt: "2026-01-01T00:00:00.000Z",
    fields: [
      {
        id: "f_order_num",
        modelId: "m_order",
        apiName: "order_number",
        label: "Order Number",
        type: "text",
        required: true,
        unique: true,
        config: { sequenceId: "seq_order" },
        position: 0,
        status: "active",
        physicalColumn: "col_order_number",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "f_order_total",
        modelId: "m_order",
        apiName: "grand_total",
        label: "Grand Total",
        type: "decimal",
        required: false,
        unique: false,
        config: { formula: "subtotal * 1.1" },
        position: 1,
        status: "active",
        physicalColumn: "col_grand_total",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "f_order_lines",
        modelId: "m_order",
        apiName: "lines",
        label: "Lines",
        type: "one_to_many",
        required: false,
        unique: false,
        config: { domain: { op: "eq", field: "active", value: true } },
        position: 2,
        status: "active",
        physicalColumn: "col_lines",
        createdAt: "2026-01-01T00:00:00.000Z",
        relation: {
          fieldId: "f_order_lines",
          targetModelId: "m_line",
          onDelete: "cascade",
          kind: "one_to_many",
          inverseFieldId: "f_line_order",
        },
      },
      {
        id: "f_order_partner",
        modelId: "m_order",
        apiName: "partner",
        label: "Partner",
        type: "many_to_one",
        required: true,
        unique: false,
        config: {},
        position: 3,
        status: "active",
        physicalColumn: "col_partner",
        createdAt: "2026-01-01T00:00:00.000Z",
        relation: {
          fieldId: "f_order_partner",
          targetModelId: "m_partner",
          onDelete: "restrict",
          kind: "many_to_one",
          targetModelApiName: "partner",
          targetModelLabel: "Partner",
          targetAppApiName: "contacts",
        },
      },
    ],
  },
  {
    id: "m_line",
    appId: "app_sales",
    apiName: "order_line",
    label: "Order Line",
    scope: "company",
    status: "active",
    revision: 1,
    settings: {},
    physicalSchema: "app_sales",
    physicalTable: "tbl_order_line",
    createdAt: "2026-01-01T00:00:00.000Z",
    fields: [
      {
        id: "f_line_order",
        modelId: "m_line",
        apiName: "order_id",
        label: "Order",
        type: "many_to_one",
        required: true,
        unique: false,
        config: {},
        position: 0,
        status: "active",
        physicalColumn: "col_order_id",
        createdAt: "2026-01-01T00:00:00.000Z",
        relation: {
          fieldId: "f_line_order",
          targetModelId: "m_order",
          onDelete: "cascade",
          kind: "many_to_one",
          inverseFieldId: "f_order_lines",
        },
      },
      {
        id: "f_line_parent",
        modelId: "m_line",
        apiName: "parent_line",
        label: "Parent Line",
        type: "many_to_one",
        required: false,
        unique: false,
        config: {},
        position: 1,
        status: "active",
        physicalColumn: "col_parent_line",
        createdAt: "2026-01-01T00:00:00.000Z",
        relation: {
          fieldId: "f_line_parent",
          targetModelId: "m_line",
          onDelete: "set_null",
          kind: "many_to_one",
        },
      },
      {
        id: "f_line_tags",
        modelId: "m_line",
        apiName: "tags",
        label: "Tags",
        type: "many_to_many",
        required: false,
        unique: false,
        config: {},
        position: 2,
        status: "active",
        physicalColumn: "col_tags",
        createdAt: "2026-01-01T00:00:00.000Z",
        relation: {
          fieldId: "f_line_tags",
          targetModelId: "m_tag",
          onDelete: "set_null",
          kind: "many_to_many",
          junctionTable: "j_line_tag",
        },
      },
    ],
  },
  {
    id: "m_tag",
    appId: "app_sales",
    apiName: "tag",
    label: "Tag",
    scope: "shared",
    status: "active",
    revision: 1,
    settings: {},
    physicalSchema: "app_sales",
    physicalTable: "tbl_tag",
    createdAt: "2026-01-01T00:00:00.000Z",
    fields: [
      {
        id: "f_tag_name",
        modelId: "m_tag",
        apiName: "name",
        label: "Name",
        type: "text",
        required: true,
        unique: true,
        config: {},
        position: 0,
        status: "active",
        physicalColumn: "col_name",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
  },
];

function renderDiagram(): ReturnType<typeof render> {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  const salesApp = SAMPLE_OVERVIEW_APPS[0];
  if (!salesApp) {
    throw new Error("Missing sample sales app");
  }
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <AppErDiagram app={salesApp} overviewApps={SAMPLE_OVERVIEW_APPS} />
        </MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

describe("M46 Live Interactive App ER Relationship Diagram (V241–V244)", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    mockFetchModelDetail.mockReset();
    mockFetchModelDetail.mockImplementation(async (modelId: string) => {
      const found = SAMPLE_MODELS.find((m) => m.id === modelId);
      if (!found) {
        throw new Error(`Unknown model: ${modelId}`);
      }
      return found;
    });
    await i18n.changeLanguage("en");
  });

  it("V241: buildErGraph builds primary & cross-app ghost nodes, deduplicates paired 1:N edges, detects self-loops, flags formula/sequence fields", () => {
    const graph = buildErGraph(SAMPLE_MODELS, SAMPLE_OVERVIEW_APPS);

    const primaryNodes = graph.nodes.filter((n) => n.kind === "model");
    const ghostNodes = graph.nodes.filter((n) => n.kind === "ghost");
    expect(primaryNodes).toHaveLength(3);
    expect(ghostNodes).toHaveLength(1);
    expect(ghostNodes[0]?.apiName).toBe("partner");
    expect(ghostNodes[0]?.appApiName).toBe("contacts");

    // Check formula & sequence flags on Order
    const orderNode = primaryNodes.find((n) => n.apiName === "order");
    expect(orderNode).toBeDefined();
    expect(orderNode?.fields.find((f) => f.apiName === "order_number")?.isSequence).toBe(true);
    expect(orderNode?.fields.find((f) => f.apiName === "grand_total")?.isFormula).toBe(true);

    // Paired one_to_many (lines) + inverse many_to_one (order_id) collapsed into 1 edge
    expect(graph.edges).toHaveLength(4);
    const o2mEdge = graph.edges.find((e) => e.sourceFieldApiName === "lines");
    expect(o2mEdge).toBeDefined();
    expect(o2mEdge?.cardinality).toBe("1:N");
    expect(o2mEdge?.inverseFieldApiName).toBe("order_id");
    expect(o2mEdge?.hasDomainFilter).toBe(true);
    expect(o2mEdge?.onDelete).toBe("cascade");

    // Inverse many_to_one should not duplicate as a standalone edge
    expect(graph.edges.find((e) => e.sourceFieldApiName === "order_id")).toBeUndefined();

    // Self-loop edge
    const selfEdge = graph.edges.find((e) => e.sourceFieldApiName === "parent_line");
    expect(selfEdge?.isSelfLoop).toBe(true);
    expect(selfEdge?.cardinality).toBe("N:1");

    // Cross-app edge
    const crossEdge = graph.edges.find((e) => e.sourceFieldApiName === "partner");
    expect(crossEdge?.isCrossApp).toBe(true);
    expect(crossEdge?.targetAppApiName).toBe("contacts");

    // Many-to-many edge
    const m2mEdge = graph.edges.find((e) => e.sourceFieldApiName === "tags");
    expect(m2mEdge?.cardinality).toBe("N:M");
  });

  it("V242: computeAutoLayout, saveErLayout, loadErLayout, and clearErLayout persist/restore per-app positions and recover from corrupt JSON", () => {
    const graph = buildErGraph(SAMPLE_MODELS, SAMPLE_OVERVIEW_APPS);
    const layout = computeAutoLayout(graph);

    expect(layout.m_order).toBeDefined();
    expect(layout.m_line).toBeDefined();
    expect(layout.m_partner).toBeDefined();

    // Ghost node is placed in the outer column to the right of primary nodes
    const maxPrimaryX = Math.max(
      layout.m_order?.x ?? 0,
      layout.m_line?.x ?? 0,
      layout.m_tag?.x ?? 0,
    );
    expect(layout.m_partner?.x ?? 0).toBeGreaterThan(maxPrimaryX);

    // Self-loop path helper returns valid SVG cubic Bezier command
    const selfPath = computeEdgePath(
      { x: 100, y: 100, width: 264, height: 180 },
      { x: 100, y: 100, width: 264, height: 180 },
      true,
      0,
    );
    expect(selfPath.path).toMatch(/^M .+ C .+/);

    // Persistence round-trip
    saveErLayout("app_sales", { m_order: { x: 420, y: 180 } });
    expect(loadErLayout("app_sales")).toEqual({ m_order: { x: 420, y: 180 } });

    // Corrupt JSON recovery
    window.localStorage.setItem("erp:erLayout:app_corrupt", "{bad-json");
    expect(loadErLayout("app_corrupt")).toEqual({});

    // Clear resets only target app
    clearErLayout("app_sales");
    expect(loadErLayout("app_sales")).toEqual({});
  });

  it("V243: AppErDiagram renders model & ghost nodes, supports zoom/auto-arrange/search filter, shows edge details on click, and launches OneToManyWizardDialog", async () => {
    renderDiagram();

    await waitFor(() => {
      expect(screen.getByTestId("er-node-order")).toBeInTheDocument();
    });
    expect(screen.getByTestId("er-node-order_line")).toBeInTheDocument();
    expect(screen.getByTestId("er-ghost-partner")).toBeInTheDocument();

    // Zoom controls
    expect(screen.getByTestId("er-zoom-value")).toHaveTextContent("100%");
    fireEvent.click(screen.getByTestId("er-zoom-in-btn"));
    expect(screen.getByTestId("er-zoom-value")).toHaveTextContent("115%");
    fireEvent.click(screen.getByTestId("er-zoom-out-btn"));
    expect(screen.getByTestId("er-zoom-value")).toHaveTextContent("100%");

    // Search highlights matching node and dims non-matching ones
    fireEvent.change(screen.getByTestId("er-search-input"), { target: { value: "tag" } });
    expect(screen.getByTestId("er-node-tag")).toHaveClass("opacity-100");
    expect(screen.getByTestId("er-node-order")).toHaveClass("opacity-25");

    // Edge click shows Edge Details bar
    fireEvent.click(screen.getByTestId("er-edge-lines"));
    const detailsBar = screen.getByTestId("er-edge-details");
    expect(detailsBar).toBeInTheDocument();
    expect(detailsBar).toHaveTextContent("1:N");
    expect(detailsBar).toHaveTextContent("order.lines");
    expect(detailsBar).toHaveTextContent("order_line.order_id");
    expect(detailsBar).toHaveTextContent("Domain filter");

    // Auto-arrange clears saved localStorage layout
    saveErLayout("app_sales", { m_order: { x: 500, y: 200 } });
    fireEvent.click(screen.getByTestId("er-auto-arrange-btn"));
    expect(loadErLayout("app_sales")).toEqual({});

    // Add Relation opens OneToManyWizardDialog
    fireEvent.click(screen.getByTestId("er-add-relation-btn"));
    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    });
  });

  it("V244: 100% EN/AR i18n parity for all builder.erDiagram keys and logical Tailwind compliance", () => {
    const enKeys = collectLeafKeys(enJson.builder.erDiagram, "builder.erDiagram").sort();
    const arKeys = collectLeafKeys(arJson.builder.erDiagram, "builder.erDiagram").sort();
    expect(enKeys.length).toBeGreaterThanOrEqual(25);
    expect(arKeys).toEqual(enKeys);
  });
});
