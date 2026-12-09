import type { WizardField } from "@erp/shared";
import { describe, expect, it } from "vitest";
import {
  buildActionPayload,
  buildRulePayload,
  draftFieldToWizardField,
  parseRolesInput,
  reorderWizardFields,
  type RuleFormValues,
  validateExpressionLive,
  validateRuleForm,
  wizardFieldToDraftField,
} from "@/features/builder/automation/automation-helpers";
import type { DraftField } from "@/features/builder/draft";

describe("M7b pure automation helpers", () => {
  it("V57: validateExpressionLive validates valid, invalid, and empty expressions", () => {
    expect(validateExpressionLive("qty * unit_price")).toEqual({ ok: true });
    expect(validateExpressionLive('status == "approved" && total > 0')).toEqual({ ok: true });

    const invalid = validateExpressionLive("qty * (");
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.length).toBeGreaterThan(0);
    }

    const empty = validateExpressionLive("   ");
    expect(empty.ok).toBe(false);
  });

  it("V58: validateRuleForm and buildRulePayload enforce RuleKind-specific requirements", () => {
    const base: RuleFormValues = {
      name: "calc_total",
      label: "Calculate Total",
      kind: "computed",
      targetField: "",
      watchField: "",
      expression: "qty * price",
      conditionExpr: "",
      message: "",
      uiEffect: "",
      enabled: true,
    };

    expect(validateRuleForm(base).targetField).toBe("builder.rules.errors.targetFieldRequired");

    const onChangeMissingWatch: RuleFormValues = {
      ...base,
      kind: "on_change",
      targetField: "total",
      watchField: "",
    };
    expect(validateRuleForm(onChangeMissingWatch).watchField).toBe(
      "builder.rules.errors.watchFieldRequired",
    );

    const validationMissingMsg: RuleFormValues = {
      ...base,
      kind: "validation",
      targetField: "",
      message: "",
    };
    expect(validateRuleForm(validationMissingMsg).message).toBe(
      "builder.rules.errors.messageRequired",
    );

    const uiMissingEffect: RuleFormValues = {
      ...base,
      kind: "ui_condition",
      targetField: "discount",
      uiEffect: "",
    };
    expect(validateRuleForm(uiMissingEffect).uiEffect).toBe(
      "builder.rules.errors.uiEffectRequired",
    );

    const validComputed: RuleFormValues = {
      ...base,
      targetField: "total",
      conditionExpr: "qty > 0",
    };
    expect(validateRuleForm(validComputed)).toEqual({});
    expect(buildRulePayload("m_123", validComputed)).toEqual({
      modelId: "m_123",
      name: "calc_total",
      label: "Calculate Total",
      kind: "computed",
      targetField: "total",
      watchField: null,
      expression: "qty * price",
      conditionExpr: "qty > 0",
      message: null,
      uiEffect: null,
      enabled: true,
    });
  });

  it("V59: parseRolesInput and buildActionPayload normalize roles, visibilityExpr, and confirm fields", () => {
    expect(parseRolesInput(" admin , manager, admin , , accountant ")).toEqual([
      "admin",
      "manager",
      "accountant",
    ]);
    expect(parseRolesInput("   ")).toEqual([]);

    const payload = buildActionPayload("app_1", "mod_1", {
      name: "approve_order",
      label: "Approve Order",
      scriptId: "scr_1",
      placement: "form",
      formLocation: "bar",
      variant: "default",
      requiredPermission: "update",
      allowedRolesText: "admin, sales_manager, admin",
      visibilityExpr: "   ",
      confirmTitle: " Confirm Approval ",
      confirmMessage: "",
      position: 2,
      enabled: true,
    });

    expect(payload).toEqual({
      appId: "app_1",
      modelId: "mod_1",
      scriptId: "scr_1",
      name: "approve_order",
      label: "Approve Order",
      placement: "form",
      formLocation: "bar",
      variant: "default",
      requiredPermission: "update",
      allowedRoles: ["admin", "sales_manager"],
      visibilityExpr: null,
      confirmTitle: "Confirm Approval",
      confirmMessage: null,
      position: 2,
      enabled: true,
    });
  });

  it("V60: draftFieldToWizardField, wizardFieldToDraftField, and reorderWizardFields bridge FieldEditorDialog", () => {
    const decimalDraft: DraftField = {
      clientKey: "k1",
      label: "Amount",
      apiName: "amount",
      apiNameTouched: true,
      type: "decimal",
      required: true,
      unique: true,
      decimalPrecision: 12,
      decimalScale: 2,
      selectOptions: [{ value: "", label: "" }],
      targetModelId: "",
      onDelete: "restrict",
    };

    const wizDecimal = draftFieldToWizardField(decimalDraft);
    expect(wizDecimal).toEqual({
      apiName: "amount",
      label: "Amount",
      type: "decimal",
      required: true,
      config: { precision: 12, scale: 2 },
    });

    const roundTripped = wizardFieldToDraftField(wizDecimal, "k1");
    expect(roundTripped.apiName).toBe("amount");
    expect(roundTripped.decimalPrecision).toBe(12);
    expect(roundTripped.decimalScale).toBe(2);
    expect(roundTripped.required).toBe(true);
    expect(roundTripped.unique).toBe(false);

    const fields: WizardField[] = [
      wizDecimal,
      { apiName: "reason", label: "Reason", type: "text", required: false, config: {} },
    ];
    const movedDown = reorderWizardFields(fields, 0, "down");
    expect(movedDown.map((f) => f.apiName)).toEqual(["reason", "amount"]);
    const movedUp = reorderWizardFields(movedDown, 1, "up");
    expect(movedUp.map((f) => f.apiName)).toEqual(["amount", "reason"]);
    // Out-of-bounds is a no-op
    expect(reorderWizardFields(fields, 0, "up").map((f) => f.apiName)).toEqual([
      "amount",
      "reason",
    ]);
  });
});
