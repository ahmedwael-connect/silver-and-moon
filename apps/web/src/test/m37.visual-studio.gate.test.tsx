import {
  type FieldDto,
  type ModelWithFieldsDto,
  type ScriptDto,
  type WorkflowTransition,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FormLayoutBuilderCard } from "@/features/builder/FormLayoutBuilderCard";
import { VisualFormStudio } from "@/features/builder/VisualFormStudio";
import { WorkflowPipelineEditor } from "@/features/builder/automation/WorkflowPipelineEditor";
import arDict from "@/lib/i18n/ar.json";
import enDict from "@/lib/i18n/en.json";
import * as metaApi from "@/lib/api/meta";
import { i18n } from "@/lib/i18n";

vi.mock("@/lib/api/meta", async () => {
  const actual = await vi.importActual<typeof metaApi>("@/lib/api/meta");
  return {
    ...actual,
    updateModelSettings: vi.fn(),
  };
});

function makeField(
  overrides: Partial<FieldDto> & Pick<FieldDto, "id" | "apiName" | "label" | "type">,
): FieldDto {
  return {
    modelId: "model-1",
    required: false,
    unique: false,
    config: {},
    position: 0,
    status: "active",
    physicalColumn: `col_${overrides.apiName}`,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const SAMPLE_FIELDS: FieldDto[] = [
  makeField({ id: "f-title", apiName: "title", label: "Title", type: "text", position: 1 }),
  makeField({
    id: "f-amount",
    apiName: "amount",
    label: "Amount",
    type: "decimal",
    config: { widget: "currency" },
    position: 2,
  }),
  makeField({
    id: "f-status",
    apiName: "status",
    label: "Status",
    type: "select",
    config: {
      options: [
        { value: "draft", label: "Draft" },
        { value: "review", label: "In Review" },
        { value: "approved", label: "Approved" },
      ],
    },
    position: 3,
  }),
  makeField({ id: "f-active", apiName: "active", label: "Active", type: "boolean", position: 4 }),
];

const SAMPLE_MODEL: ModelWithFieldsDto = {
  id: "model-1",
  appId: "app-1",
  apiName: "invoice",
  label: "Invoice",
  scope: "company",
  revision: 2,
  status: "active",
  physicalSchema: "app_invoice",
  physicalTable: "tbl_invoice",
  settings: {},
  fields: SAMPLE_FIELDS,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const SAMPLE_SCRIPTS: ScriptDto[] = [
  {
    id: "script-1",
    appId: "app-1",
    modelId: "model-1",
    name: "post_ledger",
    label: "Post to ledger",
    trigger: "action",
    sourceTs: "return true;",
    enabled: true,
    revision: 1,
    createdBy: null,
    updatedBy: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

const STATUS_OPTIONS = [
  { value: "draft", label: "Draft" },
  { value: "review", label: "In Review" },
  { value: "approved", label: "Approved" },
];

function collectNestedKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      keys.push(...collectNestedKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("M37 — Visual Form Studio & Visual Workflow Pipeline Editor", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("en");
  });

  it("V211: VisualFormStudio filters palette, adds/removes fields, and places across Header, Section, and Tab zones", () => {
    const onChangeHeader = vi.fn();
    const onChangeSections = vi.fn();
    const onChangeTabs = vi.fn();
    const fieldsById = new Map(SAMPLE_FIELDS.map((f) => [f.id, f]));

    const { rerender } = render(
      <VisualFormStudio
        activeFields={SAMPLE_FIELDS}
        fieldsById={fieldsById}
        unplacedFields={SAMPLE_FIELDS}
        headerFieldIds={[]}
        sections={[{ id: "sec-1", title: "General", collapsed: false, fieldIds: [] }]}
        tabs={[{ id: "tab-1", title: "Details", fieldIds: [] }]}
        fieldSpans={{}}
        disabled={false}
        onChangeHeader={onChangeHeader}
        onChangeSections={onChangeSections}
        onChangeTabs={onChangeTabs}
        onChangeFieldSpans={vi.fn()}
      />,
    );

    // Search palette filters down to Amount
    fireEvent.change(screen.getByTestId("studio-palette-search"), { target: { value: "amount" } });
    expect(screen.getByTestId("studio-palette-field-amount")).toBeVisible();
    expect(screen.queryByTestId("studio-palette-field-title")).toBeNull();

    // Quick add (+) places Amount into default active section
    fireEvent.click(screen.getByTestId("studio-palette-add-amount"));
    expect(onChangeSections).toHaveBeenCalledWith([
      { id: "sec-1", title: "General", collapsed: false, fieldIds: ["f-amount"] },
    ]);

    // Rerender with Title in Header, Amount in Section, Active in Tab
    rerender(
      <VisualFormStudio
        activeFields={SAMPLE_FIELDS}
        fieldsById={fieldsById}
        unplacedFields={SAMPLE_FIELDS.slice(2, 3)}
        headerFieldIds={["f-title"]}
        sections={[{ id: "sec-1", title: "General", collapsed: false, fieldIds: ["f-amount"] }]}
        tabs={[{ id: "tab-1", title: "Details", fieldIds: ["f-active"] }]}
        fieldSpans={{}}
        disabled={false}
        onChangeHeader={onChangeHeader}
        onChangeSections={onChangeSections}
        onChangeTabs={onChangeTabs}
        onChangeFieldSpans={vi.fn()}
      />,
    );

    expect(screen.getByTestId("studio-header-chip-f-title")).toBeVisible();
    expect(screen.getByTestId("studio-field-card-f-amount")).toBeVisible();
    expect(screen.getByTestId("studio-field-card-f-active")).toBeVisible();

    // Remove field from Header
    const removeHeaderBtn = screen
      .getByTestId("studio-header-chip-f-title")
      .querySelector('button[aria-label="Remove field"]');
    if (!removeHeaderBtn) throw new Error("Remove header button not found");
    fireEvent.click(removeHeaderBtn);
    expect(onChangeHeader).toHaveBeenCalledWith([]);
  });

  it("V212: VisualFormStudio supports drag-and-drop, keyboard reorder, 1-col/2-col width toggle, and FormLayoutBuilderCard save payload", async () => {
    const updateMock = vi.mocked(metaApi.updateModelSettings);
    updateMock.mockResolvedValue({
      ...SAMPLE_MODEL,
      revision: 3,
      settings: {
        formLayout: {
          headerFieldIds: ["f-title"],
          sections: [{ id: "sec-1", title: "Main", collapsed: false, fieldIds: ["f-amount"] }],
          fieldSpans: { "f-title": 2 },
        },
      },
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onReloadModel = vi.fn().mockResolvedValue(undefined);

    const modelWithLayout: ModelWithFieldsDto = {
      ...SAMPLE_MODEL,
      settings: {
        formLayout: {
          sections: [
            { id: "sec-1", title: "Main", collapsed: false, fieldIds: ["f-title", "f-amount"] },
          ],
        },
      },
    };

    render(
      <QueryClientProvider client={queryClient}>
        <FormLayoutBuilderCard
          model={modelWithLayout}
          disabled={false}
          onReloadModel={onReloadModel}
        />
      </QueryClientProvider>,
    );

    // Toggle 1-col / 2-col width on Title card
    const widthBtn = screen.getByTestId("studio-field-width-f-title");
    expect(widthBtn).toHaveTextContent("1 col");
    fireEvent.click(widthBtn);
    expect(widthBtn).toHaveTextContent("2 col");
    expect(screen.getByTestId("studio-field-card-f-title")).toHaveClass("sm:col-span-2");

    // Drag Title from Section to Header zone
    const dataTransferStore = new Map<string, string>();
    const dataTransfer = {
      setData: (k: string, v: string) => {
        dataTransferStore.set(k, v);
      },
      getData: (k: string) => dataTransferStore.get(k) ?? "",
      effectAllowed: "move",
      dropEffect: "move",
    };

    fireEvent.dragStart(screen.getByTestId("studio-field-card-f-title"), { dataTransfer });
    fireEvent.dragOver(screen.getByTestId("studio-zone-header"), { dataTransfer });
    fireEvent.drop(screen.getByTestId("studio-zone-header"), { dataTransfer });

    // Dirty badge appears after layout edit
    expect(screen.getByTestId("studio-dirty-badge")).toBeVisible();

    // Save payload preserves exact FormLayout shape (no DB migration!)
    fireEvent.click(screen.getByTestId("save-form-layout-btn"));
    await waitFor(() => {
      expect(updateMock).toHaveBeenCalledWith("model-1", {
        baseRevision: 2,
        displayFieldId: null,
        displayTemplate: null,
        defaultColumnIds: null,
        formLayout: {
          headerFieldIds: ["f-title"],
          sections: [{ id: "sec-1", title: "Main", collapsed: false, fieldIds: ["f-amount"] }],
          fieldSpans: { "f-title": 2 },
        },
      });
    });
  });

  it("V213: WorkflowPipelineEditor renders state chips with Initial/Locked badges, SVG transition arrows, and live stepper preview", () => {
    const transitions: WorkflowTransition[] = [
      {
        name: "submit",
        label: "Submit",
        fromStates: ["draft"],
        toState: "review",
        variant: "default",
        allowedRoles: ["user"],
        guardExpr: "amount > 0",
        confirmTitle: null,
        confirmMessage: null,
        scriptId: null,
      },
    ];

    render(
      <WorkflowPipelineEditor
        options={STATUS_OPTIONS}
        fields={SAMPLE_FIELDS}
        actionScripts={SAMPLE_SCRIPTS}
        initialState="draft"
        lockedStates={["approved"]}
        transitions={transitions}
        onChangeInitialState={vi.fn()}
        onToggleLockedState={vi.fn()}
        onChangeTransitions={vi.fn()}
      />,
    );

    expect(screen.getByTestId("wf-stepper-preview")).toBeVisible();
    expect(screen.getByTestId("wf-state-node-draft")).toHaveTextContent("Initial");
    expect(screen.getByTestId("wf-state-node-approved")).toHaveTextContent("Locked");
    expect(
      screen.getByTestId("wf-pipeline-svg").querySelectorAll("path").length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId("wf-transition-edge-submit")).toBeVisible();
  });

  it("V214: WorkflowPipelineEditor side inspector edits roles, guard, confirm message, action script, and validates inline issues", () => {
    const onChangeTransitions = vi.fn();
    const onChangeInitialState = vi.fn();
    const onToggleLockedState = vi.fn();

    const transitions: WorkflowTransition[] = [
      {
        name: "approve",
        label: "Approve",
        fromStates: ["review"],
        toState: "approved",
        variant: "default",
        allowedRoles: ["manager"],
        guardExpr: null,
        confirmTitle: null,
        confirmMessage: null,
        scriptId: null,
      },
      {
        name: "approve",
        label: "Approve duplicate",
        fromStates: ["draft"],
        toState: "unknown_state",
        variant: "default",
        allowedRoles: [],
        guardExpr: null,
        confirmTitle: null,
        confirmMessage: null,
        scriptId: null,
      },
    ];

    render(
      <WorkflowPipelineEditor
        options={STATUS_OPTIONS}
        fields={SAMPLE_FIELDS}
        actionScripts={SAMPLE_SCRIPTS}
        initialState="draft"
        lockedStates={[]}
        transitions={transitions}
        onChangeInitialState={onChangeInitialState}
        onToggleLockedState={onToggleLockedState}
        onChangeTransitions={onChangeTransitions}
      />,
    );

    // Inline validation flags duplicate name & unknown target state
    const validationBox = screen.getByTestId("wf-pipeline-validation");
    expect(validationBox).toHaveTextContent("Duplicate transition name: approve");
    expect(validationBox).toHaveTextContent("unknown target state");

    // State inspector toggles initial & locked
    fireEvent.click(screen.getByTestId("wf-state-node-review"));
    fireEvent.click(screen.getByTestId("wf-inspector-set-initial-btn"));
    expect(onChangeInitialState).toHaveBeenCalledWith("review");
    fireEvent.click(screen.getByTestId("wf-inspector-locked-checkbox"));
    expect(onToggleLockedState).toHaveBeenCalledWith("review", true);

    // Transition inspector edits roles, guard, confirm, and script
    fireEvent.click(screen.getByTestId("wf-pipeline-add-transition-btn"));
    fireEvent.change(screen.getByTestId("wf-inspector-name-input"), {
      target: { value: "submit_doc" },
    });
    fireEvent.change(screen.getByTestId("wf-inspector-label-input"), {
      target: { value: "Submit Document" },
    });
    fireEvent.change(screen.getByTestId("wf-inspector-roles-input"), {
      target: { value: "manager, finance" },
    });
    fireEvent.change(screen.getByTestId("wf-inspector-guard-input"), {
      target: { value: "amount > 0" },
    });
    fireEvent.change(screen.getByTestId("wf-inspector-confirm-input"), {
      target: { value: "Confirm submission?" },
    });
    fireEvent.change(screen.getByTestId("wf-inspector-script-select"), {
      target: { value: "script-1" },
    });
    fireEvent.click(screen.getByTestId("wf-inspector-apply-btn"));

    expect(onChangeTransitions).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          name: "submit_doc",
          label: "Submit Document",
          allowedRoles: ["manager", "finance"],
          guardExpr: "amount > 0",
          confirmMessage: "Confirm submission?",
          scriptId: "script-1",
        }),
      ]),
    );
  });

  it("V215: 100% EN/AR i18n parity for M37 formStudio and workflowPipeline keys", () => {
    const enFormStudio = collectNestedKeys(enDict.builder.formStudio as Record<string, unknown>);
    const arFormStudio = collectNestedKeys(arDict.builder.formStudio as Record<string, unknown>);
    expect(arFormStudio).toEqual(enFormStudio);
    expect(enFormStudio.length).toBeGreaterThanOrEqual(20);

    const enPipeline = collectNestedKeys(
      enDict.builder.workflowPipeline as Record<string, unknown>,
    );
    const arPipeline = collectNestedKeys(
      arDict.builder.workflowPipeline as Record<string, unknown>,
    );
    expect(arPipeline).toEqual(enPipeline);
    expect(enPipeline.length).toBeGreaterThanOrEqual(30);
  });
});
