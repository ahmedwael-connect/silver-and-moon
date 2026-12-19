import type { CatalogField, CatalogModel } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TFunction } from "i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ManyToManyTagsWidget } from "@/features/records/ManyToManyTagsWidget";
import { RecordChatterDrawer } from "@/features/records/RecordChatterDrawer";
import { mapServerErrorToForm } from "@/features/records/form-errors";
import { buildFormSchema } from "@/features/records/form-schema";
import * as chatterApi from "@/lib/api/chatter";
import * as dataApi from "@/lib/api/data";
import * as dbManagerApi from "@/lib/api/db-manager";
import { ApiError, getErrorMessage } from "@/lib/errors";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import { LoginPage } from "@/routes/login";

const mockAuthState = {
  user: {
    id: "00000000-0000-4000-8000-000000000001",
    email: "admin@test.local",
    displayName: "Admin",
    roles: ["admin"],
    companies: [{ id: "c1", code: "main", name: "Main Co", isDefault: true }],
  },
  isBooting: false,
  login: vi.fn(),
  logout: vi.fn(),
  refreshUser: vi.fn(),
};

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => mockAuthState,
}));

const mockT = ((key: string, opts?: Record<string, unknown>) => {
  if (opts && "defaultValue" in opts && typeof opts.defaultValue === "string") {
    return `${key}:${opts.defaultValue}`;
  }
  return key;
}) as unknown as TFunction;

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: mockT,
    i18n: { language: "en", changeLanguage: vi.fn() },
  }),
}));

function flattenKeysWithPlaceholders(
  obj: Record<string, unknown>,
  prefix = "",
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const [key, val] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof val === "string") {
      const matches = Array.from(val.matchAll(/\{\{(\w+)\}\}/g))
        .map((m) => m[1] ?? "")
        .sort();
      result.set(fullKey, matches);
    } else if (typeof val === "object" && val !== null && !Array.isArray(val)) {
      for (const [k, v] of flattenKeysWithPlaceholders(val as Record<string, unknown>, fullKey)) {
        result.set(k, v);
      }
    }
  }
  return result;
}

function makeField(
  overrides: Partial<CatalogField> & Pick<CatalogField, "apiName" | "type">,
): CatalogField {
  return {
    label: overrides.apiName,
    required: false,
    unique: false,
    position: 0,
    config: {},
    ...overrides,
  };
}

describe("M29 Frontend ERP Stability, Forms, Relations & Builder Fixes (V179–V184)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("V179: buildFormSchema applies dynamicOverrides and uiRuleState (hidden skips required, dynamic options accepted, dynamic required enforced)", () => {
    const model: Pick<CatalogModel, "fields"> = {
      fields: [
        makeField({ apiName: "secret", type: "text", required: true }),
        makeField({ apiName: "reason", type: "text", required: false }),
        makeField({
          apiName: "status",
          type: "select",
          config: { options: [{ value: "open", label: "Open" }] },
        }),
      ],
    };

    const schema = buildFormSchema(model, {
      mode: "create",
      t: mockT,
      uiRuleState: {
        hiddenFields: new Set(["secret"]),
        requiredFields: new Set(),
      },
      dynamicOverrides: {
        reason: { required: true },
        status: {
          options: [
            { value: "open", label: "Open" },
            { value: "escalated", label: "Escalated" },
          ],
        },
      },
    });

    const failing = schema.safeParse({
      secret: "",
      reason: "",
      status: "escalated",
    });
    expect(failing.success).toBe(false);
    if (!failing.success) {
      const paths = failing.error.issues.map((i) => i.path[0]);
      expect(paths).not.toContain("secret");
      expect(paths).toContain("reason");
      expect(paths).not.toContain("status");
    }

    const passing = schema.safeParse({
      secret: "",
      reason: "Customer requested priority",
      status: "escalated",
    });
    expect(passing.success).toBe(true);
  });

  it("V180: getErrorMessage and mapServerErrorToForm preserve non-empty SCRIPT_ABORTED messages and fall back when empty", () => {
    const customErr = new ApiError(400, "SCRIPT_ABORTED", "Credit limit exceeded for customer");
    expect(getErrorMessage(mockT, customErr)).toBe("Credit limit exceeded for customer");

    const mapped = mapServerErrorToForm(customErr, { fields: [] }, mockT);
    expect(mapped.bannerError).toBe("Credit limit exceeded for customer");

    const emptyErr = new ApiError(400, "SCRIPT_ABORTED", "   ");
    expect(getErrorMessage(mockT, emptyErr)).toBe("errors.SCRIPT_ABORTED");
  });

  it("V181: LoginPage stays on /login?db=<name> when already authenticated with DB pre-selected", async () => {
    vi.spyOn(dbManagerApi, "fetchPublicDatabases").mockResolvedValue({
      enabled: true,
      databases: ["default_db", "tenant_two"],
      defaultDatabase: "default_db",
    });

    render(
      <MemoryRouter initialEntries={["/login?db=tenant_two"]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<div data-testid="home-redirected">Home</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const dbSelect = await screen.findByTestId("login-db-select");
    expect(dbSelect).toBeVisible();
    await waitFor(() => {
      expect((dbSelect as HTMLSelectElement).value).toBe("tenant_two");
    });
    expect(screen.queryByTestId("home-redirected")).not.toBeInTheDocument();
  });

  it("V182: ManyToManyTagsWidget supports UUID string arrays alongside { id, label } objects and resolves labels", async () => {
    const uuid1 = "11111111-1111-4111-8111-111111111111";
    const uuid2 = "22222222-2222-4222-8222-222222222222";
    vi.spyOn(dataApi, "fetchRelationOptions").mockResolvedValue({
      items: [
        {
          id: uuid1,
          label: "VIP",
          record: { id: uuid1, name: "VIP", createdAt: "", updatedAt: "" },
        },
        {
          id: uuid2,
          label: "Priority",
          record: { id: uuid2, name: "Priority", createdAt: "", updatedAt: "" },
        },
      ],
      total: 2,
      hasMore: false,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tagField = makeField({
      apiName: "tags",
      type: "many_to_many",
      relation: {
        app: "crm",
        model: "tag",
        kind: "many_to_many",
        targetReadable: true,
      },
    });

    render(
      <QueryClientProvider client={qc}>
        <ManyToManyTagsWidget
          id="field-tags"
          field={tagField}
          value={JSON.stringify([uuid1, { id: uuid2, label: "Priority" }])}
          onChange={vi.fn()}
          onBlur={vi.fn()}
          disabled={false}
          hasError={false}
          companyCode="main"
          companyId="c1"
          parentApp="crm"
          parentModel="contact"
          t={mockT}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText("Priority")).toBeVisible();
    await waitFor(() => {
      expect(screen.getByText("VIP")).toBeVisible();
    });
  });

  it("V183: RecordChatterDrawer disables activity save when no activity types exist and shows loading/error states", async () => {
    vi.spyOn(chatterApi, "fetchChatterTimeline").mockRejectedValue(new Error("boom"));
    vi.spyOn(chatterApi, "fetchRecordActivities").mockRejectedValue(new Error("boom"));
    vi.spyOn(chatterApi, "fetchMentionableUsers").mockResolvedValue([]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <RecordChatterDrawer
          companyCode="main"
          companyId="c1"
          appApiName="crm"
          modelApiName="contact"
          recordId="00000000-0000-4000-8000-000000000099"
          recordUpdatedAt="2026-01-01T00:00:00.000Z"
          fields={[]}
          activityTypes={[]}
          canUpdate={true}
          isArchived={false}
          isLocked={false}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("chatter-drawer-toggle"));
    await waitFor(() => {
      expect(screen.getByTestId("chatter-timeline-error")).toBeVisible();
    });

    fireEvent.click(screen.getByTestId("chatter-tab-activities"));
    await waitFor(() => {
      expect(screen.getByTestId("chatter-activities-error")).toBeVisible();
    });

    fireEvent.click(screen.getByTestId("schedule-activity-btn"));
    expect(screen.getByTestId("activity-no-types-hint")).toBeVisible();
    fireEvent.change(screen.getByTestId("activity-summary-input"), {
      target: { value: "Follow up" },
    });
    expect(screen.getByTestId("activity-submit-btn")).toBeDisabled();
  });

  it("V184: en.json and ar.json maintain 100% key and placeholder parity for M29 keys", () => {
    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    expect(enMap.has("form.unsavedActionDialog.saveFirst")).toBe(true);
    expect(enMap.has("form.unsavedActionDialog.discardAndContinue")).toBe(true);
    expect(enMap.has("chatter.noActivityTypesHint")).toBe(true);
    expect(enMap.has("chatter.timelineError")).toBe(true);
    expect(enMap.has("chatter.activitiesError")).toBe(true);
    expect(enMap.has("builder.gallery.planModal.destructiveWarning")).toBe(true);
    expect(enMap.has("builder.gallery.planModal.confirmDestructive")).toBe(true);

    const missingInAr = [...enMap.keys()].filter((k) => !arMap.has(k));
    const missingInEn = [...arMap.keys()].filter((k) => !enMap.has(k));
    expect(missingInAr).toEqual([]);
    expect(missingInEn).toEqual([]);

    for (const [k, enPlaceholders] of enMap.entries()) {
      expect(arMap.get(k)).toEqual(enPlaceholders);
    }
  });
});
