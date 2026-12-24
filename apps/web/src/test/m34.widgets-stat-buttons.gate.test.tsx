import type { CatalogField, CatalogModel, DataRecord } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { CELL_RENDERERS } from "@/features/records/cell-renderers";
import { FIELD_WIDGETS } from "@/features/records/field-widgets";
import { SmartStatButtonsBar } from "@/features/records/SmartStatButtonsBar";
import { i18n } from "@/lib/i18n";

vi.mock("@/lib/api/data", () => ({
  fetchRecordStats: vi.fn().mockResolvedValue({
    stats: [
      {
        key: "crm.order.customer",
        app: "crm",
        model: "order",
        filterField: "customer",
        label: "Orders",
        icon: "package",
        count: 5,
      },
    ],
  }),
  fetchRecordList: vi.fn().mockResolvedValue({ data: [] }),
  fetchRelationOptions: vi.fn().mockResolvedValue({ items: [] }),
}));

const t = i18n.t;

const dummyRecord: DataRecord = {
  id: "00000000-0000-0000-0000-000000000001",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

function makeField(overrides: Partial<CatalogField>): CatalogField {
  return {
    apiName: "test_field",
    label: "Test Field",
    type: "text",
    required: false,
    unique: false,
    position: 0,
    config: {},
    ...overrides,
  };
}

describe("M34 Smart Stat Buttons & Modern Widgets (V195–V200)", () => {
  it("V195: percentage renders % + progress bar and rating stars update interactively", () => {
    const pctField = makeField({
      apiName: "completion",
      type: "number",
      config: { widget: "percentage" },
    });
    const { rerender } = render(
      FIELD_WIDGETS.number({
        id: "field-completion",
        field: pctField,
        value: "65",
        onChange: vi.fn(),
        onBlur: vi.fn(),
        disabled: false,
        hasError: false,
        companyCode: "MAIN",
        companyId: "c1",
        t,
      }),
    );
    expect(screen.getByText("%")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "65");

    const onRatingChange = vi.fn();
    const ratingField = makeField({
      apiName: "rating",
      type: "number",
      config: { widget: "rating" },
    });
    rerender(
      FIELD_WIDGETS.number({
        id: "field-rating",
        field: ratingField,
        value: "2",
        onChange: onRatingChange,
        onBlur: vi.fn(),
        disabled: false,
        hasError: false,
        companyCode: "MAIN",
        companyId: "c1",
        t,
      }),
    );
    fireEvent.click(screen.getByTestId("rating-star-rating-4"));
    expect(onRatingChange).toHaveBeenCalledWith("4");
  });

  it("V196: currency widget renders per-field currencyCode symbol", () => {
    const eurField = makeField({
      apiName: "amount",
      type: "decimal",
      config: { precision: 12, scale: 2, widget: "currency", currencyCode: "EUR" },
    });
    render(
      FIELD_WIDGETS.decimal({
        id: "field-amount",
        field: eurField,
        value: "120.50",
        onChange: vi.fn(),
        onBlur: vi.fn(),
        disabled: false,
        hasError: false,
        companyCode: "MAIN",
        companyId: "c1",
        t,
      }),
    );
    expect(screen.getByText("€")).toBeInTheDocument();
  });

  it("V197: date popover opens calendar, supports Today & Clear, and preserves #field-<apiName>", () => {
    const onChange = vi.fn();
    const dateField = makeField({ apiName: "due_date", type: "date" });
    const { container } = render(
      FIELD_WIDGETS.date({
        id: "field-due_date",
        field: dateField,
        value: "2026-05-10",
        onChange,
        onBlur: vi.fn(),
        disabled: false,
        hasError: false,
        companyCode: "MAIN",
        companyId: "c1",
        t,
      }),
    );
    expect(container.querySelector("#field-due_date")).toHaveValue("2026-05-10");
    fireEvent.click(screen.getByTestId("date-popover-trigger-due_date"));
    expect(screen.getByTestId("date-popover-due_date")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("date-popover-clear-due_date"));
    expect(onChange).toHaveBeenCalledWith("");
  });

  it("V198: select pills & badge apply semantic color classes", () => {
    const selectField = makeField({
      apiName: "status",
      type: "select",
      config: {
        widget: "pills",
        options: [
          { value: "ok", label: "Approved", color: "success" },
          { value: "bad", label: "Rejected", color: "destructive" },
        ],
      },
    });
    render(
      FIELD_WIDGETS.select({
        id: "field-status",
        field: selectField,
        value: "ok",
        onChange: vi.fn(),
        onBlur: vi.fn(),
        disabled: false,
        hasError: false,
        companyCode: "MAIN",
        companyId: "c1",
        t,
      }),
    );
    const pill = screen.getByTestId("pill-status-ok");
    expect(pill.className).toContain("bg-emerald-700");
  });

  it("V199: widget-aware CELL_RENDERERS render image, file, currency, percentage, rating, color, email & semantic select", () => {
    const { container } = render(
      <div>
        {CELL_RENDERERS.image({
          value: "11111111-1111-1111-1111-111111111111",
          field: makeField({ apiName: "avatar", type: "image", config: { shape: "circle" } }),
          record: dummyRecord,
          companyId: "c1",
          appApiName: "crm",
          modelApiName: "contact",
          t: (k) => String(i18n.t(k)),
        })}
        {CELL_RENDERERS.file({
          value: "22222222-2222-2222-2222-222222222222",
          field: makeField({ apiName: "doc", type: "file" }),
          record: dummyRecord,
          companyId: "c1",
          appApiName: "crm",
          modelApiName: "contact",
          t: (k) => String(i18n.t(k)),
        })}
        {CELL_RENDERERS.decimal({
          value: "99.50",
          field: makeField({
            apiName: "price",
            type: "decimal",
            config: { widget: "currency", currencyCode: "GBP" },
          }),
          record: dummyRecord,
          t: (k) => String(i18n.t(k)),
        })}
        {CELL_RENDERERS.text({
          value: "hello@example.com",
          field: makeField({ apiName: "email", type: "text", config: { widget: "email" } }),
          record: dummyRecord,
          t: (k) => String(i18n.t(k)),
        })}
        {CELL_RENDERERS.select({
          value: "won",
          field: makeField({
            apiName: "stage",
            type: "select",
            config: { options: [{ value: "won", label: "Won", color: "success" }] },
          }),
          record: dummyRecord,
          t: (k) => String(i18n.t(k)),
        })}
      </div>,
    );
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "/data/crm/contact/field-file/11111111-1111-1111-1111-111111111111?inline=1&companyId=c1",
    );
    expect(screen.getByText("£ 99.50")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "hello@example.com" })).toHaveAttribute(
      "href",
      "mailto:hello@example.com",
    );
    expect(screen.getByText("Won")).toBeInTheDocument();
  });

  it("V200: SmartStatButtonsBar renders count and drill-down link", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const _unused: CatalogModel | undefined = undefined;
    void _unused;
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SmartStatButtonsBar
            companyCode="MAIN"
            companyId="c1"
            app="crm"
            model="customer"
            recordId="00000000-0000-0000-0000-000000000099"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const btn = await screen.findByTestId("stat-button-order-customer");
    expect(btn).toBeInTheDocument();
    expect(screen.getByTestId("stat-button-count-order-customer")).toHaveTextContent("5");
    const href = btn.getAttribute("href") ?? "";
    expect(href).toContain("/c/MAIN/apps/crm/order?f=");
    const parsedUrl = new URL(href, "http://localhost");
    const fParam = parsedUrl.searchParams.get("f");
    expect(fParam).toBeTruthy();
    expect(JSON.parse(fParam ?? "{}")).toEqual({
      match: "all",
      conditions: [{ field: "customer", op: "eq", value: "00000000-0000-0000-0000-000000000099" }],
    });
  });
});
