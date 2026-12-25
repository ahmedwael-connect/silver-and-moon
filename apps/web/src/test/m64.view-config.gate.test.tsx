import {
  type CatalogModel,
  type DataRecord,
  type FieldDto,
  type ModelWithFieldsDto,
  resolveRowDecoration,
  type RowDecorationRule,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModelViewsConfigCard } from "@/features/builder/ModelViewsConfigCard";
import { getDecorationClassName } from "@/features/records/decorations";
import { KanbanBoardView } from "@/features/records/KanbanBoardView";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

const updateModelSettingsMock = vi.fn();

vi.mock("@/lib/api/meta", () => ({
  updateModelSettings: (...args: unknown[]) => updateModelSettingsMock(...args),
}));

vi.mock("@/lib/api/catalog", () => ({
  clearCatalogEtagCache: vi.fn(),
}));

async function createTestI18n(): Promise<typeof i18n> {
  const instance = i18n.createInstance();
  await instance.use(initReactI18next).init({
    lng: "en",
    fallbackLng: "en",
    resources: {
      en: { translation: en },
      ar: { translation: ar },
    },
    interpolation: { escapeValue: false },
  });
  return instance;
}

function makeFields(): FieldDto[] {
  return [
    {
      id: "f-title",
      modelId: "m-task",
      apiName: "title",
      label: "Title",
      type: "text",
      required: true,
      unique: false,
      config: {},
      position: 1,
      status: "active",
      physicalColumn: "title",
      createdAt: "2026-12-25T00:00:00.000Z",
    },
    {
      id: "f-status",
      modelId: "m-task",
      apiName: "status",
      label: "Status",
      type: "select",
      required: true,
      unique: false,
      config: {
        options: [
          { value: "todo", label: "To Do" },
          { value: "overdue", label: "Overdue" },
          { value: "done", label: "Done" },
        ],
      },
      position: 2,
      status: "active",
      physicalColumn: "status",
      createdAt: "2026-12-25T00:00:00.000Z",
    },
    {
      id: "f-amount",
      modelId: "m-task",
      apiName: "amount",
      label: "Amount",
      type: "decimal",
      required: false,
      unique: false,
      config: { precision: 18, scale: 2 },
      position: 3,
      status: "active",
      physicalColumn: "amount",
      createdAt: "2026-12-25T00:00:00.000Z",
    },
    {
      id: "f-due",
      modelId: "m-task",
      apiName: "due_date",
      label: "Due Date",
      type: "date",
      required: false,
      unique: false,
      config: {},
      position: 4,
      status: "active",
      physicalColumn: "due_date",
      createdAt: "2026-12-25T00:00:00.000Z",
    },
    {
      id: "f-owner",
      modelId: "m-task",
      apiName: "owner_name",
      label: "Owner",
      type: "text",
      required: false,
      unique: false,
      config: {},
      position: 5,
      status: "active",
      physicalColumn: "owner_name",
      createdAt: "2026-12-25T00:00:00.000Z",
    },
  ];
}

function makeModelDto(): ModelWithFieldsDto {
  return {
    id: "m-task",
    appId: "app-pm",
    apiName: "task",
    label: "Task",
    scope: "company",
    physicalSchema: "app_pm",
    physicalTable: "pm_task",
    revision: 3,
    status: "active",
    settings: {},
    fields: makeFields(),
    createdAt: "2026-12-25T00:00:00.000Z",
  };
}

function makeCatalogModel(viewConfig?: CatalogModel["viewConfig"]): CatalogModel {
  return {
    apiName: "task",
    label: "Task",
    scope: "company",
    revision: 3,
    softDelete: false,
    permissions: {
      read: true,
      create: true,
      update: true,
      delete: true,
    },
    fields: [
      {
        apiName: "title",
        label: "Title",
        type: "text",
        required: true,
        unique: false,
        config: {},
        position: 1,
        readonly: false,
      },
      {
        apiName: "status",
        label: "Status",
        type: "select",
        required: true,
        unique: false,
        config: {
          options: [
            { value: "todo", label: "To Do" },
            { value: "overdue", label: "Overdue" },
            { value: "done", label: "Done" },
          ],
        },
        position: 2,
        readonly: false,
      },
      {
        apiName: "amount",
        label: "Amount",
        type: "decimal",
        required: false,
        unique: false,
        config: { precision: 18, scale: 2 },
        position: 3,
        readonly: false,
      },
      {
        apiName: "owner_name",
        label: "Owner",
        type: "text",
        required: false,
        unique: false,
        config: {},
        position: 4,
        readonly: false,
      },
    ],
    ...(viewConfig !== undefined ? { viewConfig } : {}),
  };
}

function collectKeyPaths(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      keys.push(...collectKeyPaths(value as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

describe("M64 — View Customization & Conditional Decorations Gate (V307–V310)", () => {
  beforeEach(() => {
    updateModelSettingsMock.mockReset();
  });

  it("V307: ModelViewsConfigCard configures defaults, decoration rule, Kanban/Calendar, and saves", async () => {
    const model = makeModelDto();
    updateModelSettingsMock.mockResolvedValue({ ...model, revision: 4 });
    const testI18n = await createTestI18n();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={testI18n}>
          <ModelViewsConfigCard model={model} />
        </I18nextProvider>
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByTestId("vc-default-view"), { target: { value: "kanban" } });
    fireEvent.change(screen.getByTestId("vc-default-sort-field"), {
      target: { value: "updatedAt" },
    });
    fireEvent.change(screen.getByTestId("vc-default-sort-dir"), { target: { value: "desc" } });
    fireEvent.change(screen.getByTestId("vc-default-group-by"), { target: { value: "status" } });

    fireEvent.click(screen.getByTestId("vc-add-rule-btn"));
    fireEvent.change(screen.getByTestId("vc-rule-label-0"), { target: { value: "Overdue" } });
    fireEvent.change(screen.getByTestId("vc-rule-tone-0"), { target: { value: "danger" } });
    fireEvent.change(screen.getByTestId("vc-rule-condition-0"), {
      target: { value: JSON.stringify({ field: "status", op: "eq", value: "overdue" }) },
    });
    fireEvent.click(screen.getByTestId("vc-rule-bold-0"));

    fireEvent.change(screen.getByTestId("vc-kanban-groupby"), { target: { value: "status" } });
    fireEvent.change(screen.getByTestId("vc-kanban-title"), { target: { value: "title" } });
    fireEvent.change(screen.getByTestId("vc-kanban-subtotal"), { target: { value: "amount" } });
    fireEvent.click(screen.getByTestId("vc-kanban-card-field-owner_name"));

    fireEvent.change(screen.getByTestId("vc-calendar-date"), { target: { value: "due_date" } });
    fireEvent.change(screen.getByTestId("vc-calendar-title"), { target: { value: "title" } });
    fireEvent.change(screen.getByTestId("vc-calendar-color"), { target: { value: "status" } });

    fireEvent.click(screen.getByTestId("vc-save-btn"));

    await waitFor(() => {
      expect(updateModelSettingsMock).toHaveBeenCalledTimes(1);
    });

    expect(updateModelSettingsMock).toHaveBeenCalledWith("m-task", {
      baseRevision: 3,
      viewConfig: {
        defaultView: "kanban",
        defaultSortField: "updatedAt",
        defaultSortDir: "desc",
        defaultGroupBy: "status",
        rowDecorations: [
          {
            label: "Overdue",
            condition: { field: "status", op: "eq", value: "overdue" },
            tone: "danger",
            bold: true,
          },
        ],
        kanban: {
          groupByField: "status",
          cardTitleField: "title",
          cardFields: ["owner_name"],
          subtotalField: "amount",
        },
        calendar: {
          dateField: "due_date",
          titleField: "title",
          colorField: "status",
        },
      },
    });
  });

  it("V308: resolveRowDecoration + getDecorationClassName uses first-match priority, bold, and strikethrough", () => {
    const rules: RowDecorationRule[] = [
      {
        label: "Overdue danger",
        condition: { field: "status", op: "eq", value: "overdue" },
        tone: "danger",
        bold: true,
      },
      {
        label: "High value info",
        condition: { field: "amount", op: "gt", value: 100 },
        tone: "info",
        strikethrough: true,
      },
      {
        label: "Done muted",
        condition: { field: "status", op: "eq", value: "done" },
        tone: "muted",
        strikethrough: true,
      },
    ];

    const overdueHigh = resolveRowDecoration(rules, { status: "overdue", amount: 500 });
    expect(overdueHigh?.tone).toBe("danger");
    const dangerCls = getDecorationClassName(overdueHigh);
    expect(dangerCls).toContain("bg-red-50/80");
    expect(dangerCls).toContain("dark:bg-red-950/40");
    expect(dangerCls).toContain("font-semibold");
    expect(dangerCls).not.toContain("line-through");

    const doneRec = resolveRowDecoration(rules, { status: "done", amount: 10 });
    expect(doneRec?.tone).toBe("muted");
    const mutedCls = getDecorationClassName(doneRec);
    expect(mutedCls).toContain("line-through");
    expect(mutedCls).toContain("text-muted-foreground");

    expect(resolveRowDecoration(rules, { status: "todo", amount: 50 })).toBeNull();
    expect(getDecorationClassName(null)).toBe("");
  });

  it("V309: KanbanBoardView applies data-decoration-tone and renders configured cardFields", async () => {
    const testI18n = await createTestI18n();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const model = makeCatalogModel({
      rowDecorations: [
        {
          label: "Overdue",
          condition: { field: "status", op: "eq", value: "overdue" },
          tone: "danger",
          bold: true,
        },
      ],
      kanban: {
        cardTitleField: "title",
        cardFields: ["owner_name"],
      },
    });
    const groupByField = model.fields.find((f) => f.apiName === "status");
    if (!groupByField) throw new Error("Missing status field");

    const records: DataRecord[] = [
      {
        id: "rec-1",
        title: "Pay vendor invoice",
        status: "overdue",
        amount: 250,
        owner_name: "Alice",
      },
      {
        id: "rec-2",
        title: "Prepare agenda",
        status: "todo",
        amount: 0,
        owner_name: "Bob",
      },
    ];

    render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={testI18n}>
          <MemoryRouter>
            <KanbanBoardView
              model={model}
              records={records}
              groupByField={groupByField}
              companyCode="acme"
              companyId="c-1"
              appApiName="pm"
            />
          </MemoryRouter>
        </I18nextProvider>
      </QueryClientProvider>,
    );

    const overdueCard = screen.getByTestId("kanban-card-rec-1");
    expect(overdueCard.getAttribute("data-decoration-tone")).toBe("danger");
    expect(overdueCard.className).toContain("font-semibold");
    expect(overdueCard.textContent).toContain("Owner");
    expect(overdueCard.textContent).toContain("Alice");

    const todoCard = screen.getByTestId("kanban-card-rec-2");
    expect(todoCard.getAttribute("data-decoration-tone")).toBeNull();
    expect(todoCard.textContent).toContain("Bob");
  });

  it("V310: EN/AR i18n parity for all M64 builder.viewsConfig keys", () => {
    const enSection = en.builder.viewsConfig as Record<string, unknown>;
    const arSection = ar.builder.viewsConfig as Record<string, unknown>;
    const enKeys = collectKeyPaths(enSection);
    const arKeys = collectKeyPaths(arSection);
    expect(enKeys.length).toBeGreaterThan(0);
    expect(arKeys).toEqual(enKeys);
  });
});
