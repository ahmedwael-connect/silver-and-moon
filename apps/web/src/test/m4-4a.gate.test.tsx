import type { ModelWithFieldsDto, Plan } from "@erp/shared";
import { describe, expect, it } from "vitest";
import { mapBuilderError } from "@/features/builder/builder-errors";
import {
  archiveModelDesiredSpec,
  createEmptyDraftField,
  type DraftModel,
  draftModelToCreateInput,
  modelToDesiredSpec,
  validateDraftField,
} from "@/features/builder/draft";
import {
  buildPlanViewModel,
  canApplyPlan,
  resolveAcknowledgeLevel,
} from "@/features/builder/plan-view-model";
import { slugifyApiName } from "@/features/builder/slugify";
import { ApiError } from "@/lib/errors";
import { i18n } from "@/lib/i18n";

const t = i18n.t.bind(i18n);

describe("M4.4a Builder Pure Logic Unit Gate (V14–V19)", () => {
  it("V14: slugify handles labels, punctuation runs, leading digits, 40-char cap, Arabic-only, and idempotence", () => {
    expect(slugifyApiName("Sales Invoice", "model")).toBe("sales_invoice");
    expect(slugifyApiName("  Customer --- Name!! ", "field")).toBe("customer_name");
    expect(slugifyApiName("2026 Revenue", "field")).toBe("field_2026_revenue");
    expect(slugifyApiName("1st App", "app")).toBe("app_1st_app");
    expect(slugifyApiName("9Lives", "model")).toBe("model_9lives");

    const longSlug = slugifyApiName("a".repeat(60), "field");
    expect(longSlug.length).toBe(40);
    expect(longSlug).toBe("a".repeat(40));

    // Arabic-only label produces empty string so UI requires manual Latin API name
    expect(slugifyApiName("فاتورة المبيعات", "model")).toBe("");
    // Mixed Arabic + Latin keeps Latin part
    expect(slugifyApiName("فاتورة Invoice 1", "model")).toBe("invoice_1");

    // Idempotent on already-valid API names
    expect(slugifyApiName("sales_invoice_2026", "model")).toBe("sales_invoice_2026");
  });

  it("V15: draftModelToCreateInput maps all 8 field types, self relations, and draft order", () => {
    const fText = {
      ...createEmptyDraftField("k1", "text"),
      label: "Title",
      apiName: "title",
      required: true,
    };
    const fNum = { ...createEmptyDraftField("k2", "number"), label: "Qty", apiName: "qty" };
    const fDec = {
      ...createEmptyDraftField("k3", "decimal"),
      label: "Total",
      apiName: "total",
      decimalPrecision: 18,
      decimalScale: 4,
    };
    const fBool = { ...createEmptyDraftField("k4", "boolean"), label: "Active", apiName: "active" };
    const fDate = { ...createEmptyDraftField("k5", "date"), label: "Due", apiName: "due_date" };
    const fDt = {
      ...createEmptyDraftField("k6", "datetime"),
      label: "Posted",
      apiName: "posted_at",
    };
    const fSel = {
      ...createEmptyDraftField("k7", "select"),
      label: "Status",
      apiName: "status",
      selectOptions: [
        { value: "draft", label: "Draft" },
        { value: "paid", label: "Paid" },
      ],
    };
    const fRel = {
      ...createEmptyDraftField("k8", "many_to_one"),
      label: "Parent",
      apiName: "parent_id",
      targetModelId: "self",
      onDelete: "set_null" as const,
    };

    const draft: DraftModel = {
      label: "Invoice",
      apiName: "invoice",
      apiNameTouched: false,
      scope: "company",
      fields: [fText, fNum, fDec, fBool, fDate, fDt, fSel, fRel],
    };

    const payload = draftModelToCreateInput(draft);
    expect(payload.apiName).toBe("invoice");
    expect(payload.scope).toBe("company");
    expect(payload.fields?.map((f) => f.apiName)).toEqual([
      "title",
      "qty",
      "total",
      "active",
      "due_date",
      "posted_at",
      "status",
      "parent_id",
    ]);
    expect(payload.fields?.[2]?.config).toEqual({ precision: 18, scale: 4 });
    expect(payload.fields?.[6]?.config).toEqual({
      options: [
        { value: "draft", label: "Draft" },
        { value: "paid", label: "Paid" },
      ],
    });
    expect(payload.fields?.[7]?.config).toEqual({
      targetModelId: "self",
      onDelete: "set_null",
    });
  });

  it("V16: validateDraftField enforces decimal limits, select rules, set_null+required, shared-to-company, reserved and duplicate names", () => {
    const scopeMap = new Map([["m_company", "company" as const]]);

    // Decimal out of bounds
    const badDec = {
      ...createEmptyDraftField("k1", "decimal"),
      label: "Price",
      apiName: "price",
      decimalPrecision: 39,
      decimalScale: 40,
    };
    const decErrs = validateDraftField(badDec, { modelScope: "company", existingApiNames: [], t });
    expect(decErrs.precision).toBeDefined();
    expect(decErrs.scale).toBeDefined();

    // Select empty / duplicate
    const badSel = {
      ...createEmptyDraftField("k2", "select"),
      label: "State",
      apiName: "state",
      selectOptions: [
        { value: "open", label: "Open" },
        { value: "open", label: "Open 2" },
      ],
    };
    expect(
      validateDraftField(badSel, { modelScope: "company", existingApiNames: [], t }).options,
    ).toBeDefined();
    expect(
      validateDraftField(
        { ...badSel, selectOptions: [] },
        { modelScope: "company", existingApiNames: [], t },
      ).options,
    ).toBeDefined();

    // Required + set_null and shared -> company
    const badRel = {
      ...createEmptyDraftField("k3", "many_to_one"),
      label: "Invoice",
      apiName: "invoice_id",
      required: true,
      targetModelId: "m_company",
      onDelete: "set_null" as const,
    };
    const relErrs = validateDraftField(badRel, {
      modelScope: "shared",
      existingApiNames: [],
      targetScopeByModelId: scopeMap,
      t,
    });
    expect(relErrs.targetModelId).toBeDefined();
    expect(relErrs.onDelete).toBeDefined();

    // Reserved & case-insensitive duplicate
    const reservedErrs = validateDraftField(
      { ...createEmptyDraftField("k4", "text"), label: "Created", apiName: "created_at" },
      { modelScope: "company", existingApiNames: [], t },
    );
    expect(reservedErrs.apiName).toBeDefined();

    const dupErrs = validateDraftField(
      { ...createEmptyDraftField("k5", "text"), label: "Title", apiName: "title" },
      { modelScope: "company", existingApiNames: ["TITLE"], t },
    );
    expect(dupErrs.apiName).toBeDefined();
  });

  it("V17: modelToDesiredSpec preserves field IDs for identity/rename and archiveModelDesiredSpec yields { archive: true }", () => {
    const model: ModelWithFieldsDto = {
      id: "m1",
      appId: "a1",
      apiName: "invoice",
      label: "Invoice",
      scope: "company",
      status: "active",
      revision: 3,
      physicalSchema: "a_a1",
      physicalTable: "m_m1",
      createdAt: "2026-01-01T00:00:00.000Z",
      fields: [
        {
          id: "f1",
          modelId: "m1",
          apiName: "number",
          label: "Number",
          type: "text",
          required: true,
          unique: true,
          config: {},
          position: 0,
          status: "active",
          physicalColumn: "f_f1",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    };

    const identity = modelToDesiredSpec(model);
    expect(identity).toEqual({
      apiName: "invoice",
      label: "Invoice",
      scope: "company",
      fields: [
        {
          id: "f1",
          apiName: "number",
          label: "Number",
          type: "text",
          required: true,
          unique: true,
          config: {},
        },
      ],
    });

    const renamed = modelToDesiredSpec(model, { apiName: "bill", label: "Bill" });
    expect(renamed).toMatchObject({ apiName: "bill", label: "Bill" });
    if ("fields" in renamed) {
      expect(renamed.fields[0]?.id).toBe("f1");
    }

    expect(archiveModelDesiredSpec()).toEqual({ archive: true });
  });

  it("V18: plan view-model computes requirement and apply gating for all 5 step classes", () => {
    const makePlan = (highestClass: Plan["highestClass"]): Plan => ({
      modelId: "m1",
      baseRevision: 1,
      planHash: "hash1",
      highestClass,
      steps: [
        {
          id: "s1",
          op: "test",
          class: highestClass,
          description: "Step 1",
          sql: ['ALTER TABLE "a_1"."m_1" ADD COLUMN "f_1" text'],
        },
      ],
      warnings: [],
      isNoop: false,
    });

    const metaVm = buildPlanViewModel(makePlan("metadata_only"));
    expect(metaVm.ackRequirement).toBe("none");
    expect(metaVm.allSql).toHaveLength(1);
    expect(
      canApplyPlan(makePlan("metadata_only"), {
        confirmedCheckbox: false,
        typedModelName: "",
        expectedModelApiName: "invoice",
      }),
    ).toBe(true);
    expect(resolveAcknowledgeLevel(makePlan("safe"))).toBeUndefined();

    const confPlan = makePlan("needs_confirmation");
    expect(buildPlanViewModel(confPlan).ackRequirement).toBe("checkbox");
    expect(
      canApplyPlan(confPlan, {
        confirmedCheckbox: false,
        typedModelName: "",
        expectedModelApiName: "invoice",
      }),
    ).toBe(false);
    expect(
      canApplyPlan(confPlan, {
        confirmedCheckbox: true,
        typedModelName: "",
        expectedModelApiName: "invoice",
      }),
    ).toBe(true);
    expect(resolveAcknowledgeLevel(confPlan)).toBe("needs_confirmation");

    const destPlan = makePlan("destructive");
    expect(buildPlanViewModel(destPlan).ackRequirement).toBe("type_model_name");
    expect(
      canApplyPlan(destPlan, {
        confirmedCheckbox: true,
        typedModelName: "wrong",
        expectedModelApiName: "invoice",
      }),
    ).toBe(false);
    expect(
      canApplyPlan(destPlan, {
        confirmedCheckbox: false,
        typedModelName: "invoice",
        expectedModelApiName: "invoice",
      }),
    ).toBe(true);
    expect(resolveAcknowledgeLevel(destPlan)).toBe("destructive");

    const blockedPlan = makePlan("blocked");
    expect(buildPlanViewModel(blockedPlan).ackRequirement).toBe("blocked");
    expect(
      canApplyPlan(blockedPlan, {
        confirmedCheckbox: true,
        typedModelName: "invoice",
        expectedModelApiName: "invoice",
      }),
    ).toBe(false);
  });

  it("V19: mapBuilderError maps every builder server error code to the right step, field, and action", () => {
    const cases: Array<{
      code: string;
      step: string;
      field?: string;
      action: string;
      requestId?: string;
    }> = [
      { code: "APP_NAME_TAKEN", step: "basics", field: "apiName", action: "none" },
      { code: "MODEL_NAME_TAKEN", step: "basics", field: "apiName", action: "none" },
      { code: "FIELD_NAME_TAKEN", step: "fields", field: "apiName", action: "none" },
      { code: "RELATION_TARGET_NOT_FOUND", step: "fields", field: "targetModelId", action: "none" },
      {
        code: "SHARED_REFERENCES_COMPANY_MODEL",
        step: "fields",
        field: "targetModelId",
        action: "none",
      },
      { code: "PLAN_STALE", step: "plan", action: "refresh_plan" },
      { code: "LOCK_TIMEOUT", step: "plan", action: "retry" },
      { code: "STATEMENT_TIMEOUT", step: "plan", action: "retry" },
      { code: "POST_APPLY_DRIFT", step: "plan", action: "fatal_drift", requestId: "req-999" },
      { code: "PLAN_BLOCKED", step: "plan", action: "none" },
      { code: "MODEL_REFERENCED", step: "plan", action: "none" },
    ];

    for (const c of cases) {
      const mapped = mapBuilderError(
        new ApiError(400, c.code, "msg", undefined, undefined, c.requestId),
        t,
      );
      expect(mapped.step).toBe(c.step);
      expect(mapped.action).toBe(c.action);
      if (c.field) {
        expect(mapped.field).toBe(c.field);
      }
      if (c.requestId) {
        expect(mapped.message).toContain(c.requestId);
      }
    }
  });
});
