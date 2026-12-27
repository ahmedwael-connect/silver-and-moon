import type { CatalogField, CatalogModel, MetaOverviewResponseDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreateWizardDialog } from "@/features/builder/automation/CreateWizardDialog";
import { ScriptTestPanel } from "@/features/builder/scripts/ScriptTestPanel";
import { OneToManyTableWidget } from "@/features/records/OneToManyTableWidget";
import { RelationPickerModal } from "@/features/records/RelationPickerModal";
import { ApiError, getErrorMessage } from "@/lib/errors";
import { i18n } from "@/lib/i18n";
import arJson from "@/lib/i18n/ar.json";
import enJson from "@/lib/i18n/en.json";

const mockFetchRelationOptions = vi.fn();
const mockDryRunScript = vi.fn();
const mockFetchRecordList = vi.fn();
const mockListScripts = vi.fn();
const mockCreateWizard = vi.fn();

vi.mock("@/lib/api/data", () => ({
  fetchRelationOptions: (...args: unknown[]) => mockFetchRelationOptions(...args),
  fetchRecordList: (...args: unknown[]) => mockFetchRecordList(...args),
}));

vi.mock("@/lib/api/scripts", () => ({
  dryRunScript: (...args: unknown[]) => mockDryRunScript(...args),
  listScripts: (...args: unknown[]) => mockListScripts(...args),
}));

vi.mock("@/lib/api/wizards", () => ({
  createWizard: (...args: unknown[]) => mockCreateWizard(...args),
}));

function renderWithProviders(ui: ReactElement): ReturnType<typeof render> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>{ui}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

function getNestedValue(obj: Record<string, unknown>, keyPath: string): unknown {
  return keyPath.split(".").reduce<unknown>((acc, part) => {
    if (acc && typeof acc === "object" && part in acc) {
      return (acc as Record<string, unknown>)[part];
    }
    return undefined;
  }, obj);
}

describe("M80 builder & runtime trust gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchRecordList.mockResolvedValue({
      data: [],
      page: { limit: 20, offset: 0, hasMore: false },
    });
  });

  it("V332: getErrorMessage surfaces custom 4xx script abort verbatim and RelationPickerModal renders subtitle", async () => {
    const customErr = new ApiError(422, "INVALID_DATES", "End date must be on or after start date");
    expect(getErrorMessage(i18n.t, customErr)).toBe("End date must be on or after start date");

    mockFetchRelationOptions.mockResolvedValueOnce({
      items: [
        {
          id: "emp-1",
          label: "EMP-2026-0001",
          subtitle: "EMP-2026-0001 · Ahmed Wael",
          record: {
            id: "emp-1",
            createdAt: "2026-01-01T00:00:00Z",
            updatedAt: "2026-01-01T00:00:00Z",
          },
        },
      ],
      total: 1,
      hasMore: false,
    });

    renderWithProviders(
      <RelationPickerModal
        open={true}
        onOpenChange={vi.fn()}
        companyCode="demo"
        companyId="c-1"
        parentApp="hr"
        parentModel="leave_request"
        fieldApiName="employee_id"
        fieldLabel="Employee"
        alreadySelectedIds={new Set()}
        onConfirm={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("relation-picker-subtitle-emp-1")).toHaveTextContent(
        "EMP-2026-0001 · Ahmed Wael",
      );
    });
  });

  it("V333: OneToManyTableWidget disables read-only sequence and workflow state columns inline", () => {
    const targetModel: CatalogModel = {
      apiName: "task",
      label: "Task",
      scope: "company",
      revision: 1,
      fields: [
        {
          apiName: "task_no",
          label: "Task No",
          type: "text",
          required: false,
          unique: true,
          autoSequence: true,
          readonly: true,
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
          config: {
            options: [
              { value: "draft", label: "Draft" },
              { value: "done", label: "Done" },
            ],
          },
        },
        {
          apiName: "title",
          label: "Title",
          type: "text",
          required: false,
          unique: false,
          position: 2,
          config: {},
        },
        {
          apiName: "project_id",
          label: "Project",
          type: "many_to_one",
          required: true,
          unique: false,
          position: 3,
          config: {},
        },
      ],
      workflows: [
        {
          id: "wf-task",
          fieldApiName: "status",
          initialState: "draft",
          lockedStates: ["done"],
          transitions: [],
        },
      ],
      permissions: { read: true, create: true, update: true, delete: true },
    };

    const o2mField: CatalogField = {
      apiName: "tasks",
      label: "Tasks",
      type: "one_to_many",
      required: false,
      unique: false,
      position: 0,
      config: { allowCreateNew: true, allowLinkExisting: false },
      relation: {
        app: "pm",
        model: "task",
        inverseField: "project_id",
        targetReadable: true,
        columns: ["task_no", "status", "title"],
      },
    };

    const initialValue = JSON.stringify({
      rows: [
        {
          localKey: "row_1",
          id: "t-1",
          data: { task_no: "TSK-0001", status: "draft", title: "Plan sprint" },
          originalData: { task_no: "TSK-0001", status: "draft", title: "Plan sprint" },
        },
      ],
    });

    renderWithProviders(
      <OneToManyTableWidget
        id="field-tasks"
        hasError={false}
        field={o2mField}
        value={initialValue}
        onChange={vi.fn()}
        onBlur={vi.fn()}
        disabled={false}
        companyCode="demo"
        companyId="c-1"
        resolveTargetModel={() => targetModel}
        parentApp="pm"
        parentModel="project"
        t={i18n.t}
      />,
    );

    expect(screen.getByTestId("o2m-cell-tasks-0-task_no")).toBeDisabled();
    expect(screen.getByTestId("o2m-cell-tasks-0-status")).toBeDisabled();
    expect(screen.getByTestId("o2m-cell-tasks-0-title")).not.toBeDisabled();
  });

  it("V334: ScriptTestPanel diff merges partial return without marking unchanged fields Removed and i18n keys have EN/AR parity", async () => {
    mockDryRunScript.mockResolvedValueOnce({
      status: "ok",
      durationMs: 12,
      result: { days: 3 },
      logs: [],
      uiEffects: [],
    });

    renderWithProviders(<ScriptTestPanel scriptId="script-1" sourceTs="return { days: 3 };" />);

    fireEvent.change(screen.getByLabelText(i18n.t("builder.scripts.test.recordLabel")), {
      target: {
        value: JSON.stringify({ date_from: "2026-01-01", date_to: "2026-01-03", days: 0 }),
      },
    });
    fireEvent.click(screen.getByRole("button", { name: i18n.t("builder.scripts.test.runButton") }));

    await waitFor(() => {
      expect(screen.getByTestId("script-test-diff-table")).toBeInTheDocument();
    });

    const diffTable = screen.getByTestId("script-test-diff-table");
    expect(diffTable).toHaveTextContent("days");
    expect(diffTable).not.toHaveTextContent("date_from");
    expect(diffTable).not.toHaveTextContent("date_to");
    expect(diffTable).not.toHaveTextContent(i18n.t("builder.scripts.debugger.diffKinds.removed"));

    const requiredKeys = [
      "shell.openNav",
      "shell.closeNav",
      "builder.editMode.moveUp",
      "builder.editMode.moveDown",
      "builder.editMode.editField",
      "builder.editMode.removeField",
    ];
    for (const key of requiredKeys) {
      expect(getNestedValue(enJson as Record<string, unknown>, key)).toBeTypeOf("string");
      expect(getNestedValue(arJson as Record<string, unknown>, key)).toBeTypeOf("string");
    }
    expect(enJson.builder.quickSequence.openButton).not.toMatch(/^\+\s/);
    expect(arJson.builder.quickSequence.openButton).not.toMatch(/^\+\s/);
  });

  it("V335: CreateWizardDialog exposes optional Launch Button on Model section and submits launchButton payload", async () => {
    const apps: MetaOverviewResponseDto["apps"] = [
      {
        id: "app-hr",
        apiName: "hr",
        label: "HR",
        iconConfig: null,
        models: [
          {
            id: "model-leave",
            apiName: "leave_request",
            label: "Leave Request",
            scope: "company",
            revision: 1,
            fieldCount: 4,
          },
        ],
      },
    ];

    mockListScripts.mockResolvedValueOnce({
      data: [
        {
          id: "script-approve",
          appId: "app-hr",
          name: "approve_leave",
          label: "Approve Leave",
          trigger: "action",
          enabled: true,
        },
      ],
      page: { limit: 100, offset: 0, hasMore: false },
    });

    mockCreateWizard.mockResolvedValueOnce({
      id: "wiz-1",
      appId: "app-hr",
      scriptId: "script-approve",
      name: "request_approval",
      title: "Request Approval",
      description: null,
      submitLabel: null,
      fields: [],
      allowedRoles: [],
      enabled: true,
      revision: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    });

    const onCreated = vi.fn();
    renderWithProviders(
      <CreateWizardDialog
        open={true}
        onOpenChange={vi.fn()}
        apps={apps}
        defaultAppId="app-hr"
        onCreated={onCreated}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("create-wizard-script-select")).toHaveValue("script-approve");
    });

    fireEvent.change(screen.getByTestId("create-wizard-title-input"), {
      target: { value: "Request Approval" },
    });

    fireEvent.click(screen.getByTestId("wizard-launch-button-toggle"));

    expect(screen.getByTestId("wizard-launch-label-input")).toHaveValue("Request Approval");
    fireEvent.change(screen.getByTestId("wizard-launch-model-select"), {
      target: { value: "model-leave" },
    });
    fireEvent.change(screen.getByTestId("wizard-launch-placement-select"), {
      target: { value: "list" },
    });
    fireEvent.change(screen.getByTestId("wizard-launch-variant-select"), {
      target: { value: "secondary" },
    });

    fireEvent.click(screen.getByTestId("create-wizard-save-btn"));

    await waitFor(() => {
      expect(mockCreateWizard).toHaveBeenCalledWith(
        expect.objectContaining({
          appId: "app-hr",
          scriptId: "script-approve",
          name: "request_approval",
          title: "Request Approval",
          launchButton: {
            modelId: "model-leave",
            label: "Request Approval",
            placement: "list",
            variant: "secondary",
          },
        }),
      );
      expect(onCreated).toHaveBeenCalledTimes(1);
    });
  });
});
